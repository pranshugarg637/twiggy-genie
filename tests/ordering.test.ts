import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Dish, Restaurant } from "../server/models/catalog.js";
import { Confirmation, Order } from "../server/models/commerce.js";
import { User } from "../server/models/user.js";
import { buildProfile, issueToken, logIn, signUp, userFromToken } from "../server/services/accounts.js";
import { addToCart, updateCartItem, viewCart } from "../server/services/cart.js";
import { placeOrder, previewOrder } from "../server/services/checkout.js";
import { cancelOrder, trackOrder, usualDishes } from "../server/services/orders.js";
import { closeTestDb, newUser, openTestDb, reload } from "./helpers.js";

beforeAll(openTestDb);
afterAll(closeTestDb);
afterEach(() => void vi.useRealTimers());

const order = async (user: Awaited<ReturnType<typeof newUser>>, dish_id = "D0001") => {
  await addToCart(user, { dish_id });
  return placeOrder(user, (await previewOrder(user)).confirmation_id!);
};
const inTheFuture = (seconds: number) => vi.useFakeTimers({ now: Date.now() + seconds * 1000, toFake: ["Date"] });

describe("confirmation ids", () => {
  it("expire", async () => {
    const user = await newUser();
    await addToCart(user, { dish_id: "D0001" });
    const { confirmation_id } = await previewOrder(user);
    inTheFuture(601);
    await expect(placeOrder(user, confirmation_id!)).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });
    expect(await Order.countDocuments({ userId: user._id })).toBe(0);
  });
  it("are replaced by a newer preview", async () => {
    const user = await newUser();
    await addToCart(user, { dish_id: "D0001" });
    const old = await previewOrder(user);
    await previewOrder(user);
    await expect(placeOrder(user, old.confirmation_id!)).rejects.toMatchObject({ code: "CONFIRMATION_REPLACED" });
  });
  it("stop working when a price changes", async () => {
    const user = await newUser();
    await addToCart(user, { dish_id: "D0003" });
    const { confirmation_id } = await previewOrder(user);
    const { price } = (await Dish.findById("D0003").lean())!;
    await Dish.updateOne({ _id: "D0003" }, { price: price + 50 });
    try {
      await expect(placeOrder(user, confirmation_id!)).rejects.toMatchObject({ code: "CART_CHANGED" });
    } finally {
      await Dish.updateOne({ _id: "D0003" }, { price });
    }
  });
  it("stop working when the restaurant closes", async () => {
    const user = await newUser();
    await addToCart(user, { dish_id: "D0001" });
    const { confirmation_id } = await previewOrder(user);
    await Restaurant.updateOne({ _id: "R001" }, { isOpen: false });
    try {
      await expect(placeOrder(user, confirmation_id!)).rejects.toMatchObject({ code: "CART_BLOCKED" });
    } finally {
      await Restaurant.updateOne({ _id: "R001" }, { isOpen: true });
    }
  });
  it("cannot be used for a large order that was never accepted, even if the record says active", async () => {
    const user = await newUser();
    await addToCart(user, { dish_id: "D0001", quantity: 6 });
    await previewOrder(user);
    const { confirmation_id } = await previewOrder(user, { confirm_over_limit: true });
    await Confirmation.updateOne({ _id: confirmation_id }, { limitAccepted: false });
    await expect(placeOrder(user, confirmation_id!)).rejects.toMatchObject({ code: "LIMIT_NOT_ACCEPTED" });
  });
});

describe("cart", () => {
  it("keeps every item when tools are called in parallel", async () => {
    const user = await newUser();
    await Promise.all(["D0001", "D0003", "D0005", "D0006"].map((dish_id) => addToCart(user, { dish_id })));
    expect((await viewCart(user)).items).toHaveLength(4);
  });
  it("re-checks the profile at preview, not only when adding", async () => {
    const user = await newUser();
    await addToCart(user, { dish_id: "D0002" }); // Chettinad Chicken
    await User.updateOne({ _id: user._id }, { "profile.diet": "veg" });
    const vegetarian = await reload(user);
    expect((await viewCart(vegetarian)).problems[0]).toContain("not vegetarian");
    await expect(previewOrder(vegetarian)).rejects.toMatchObject({ code: "CART_BLOCKED" });
    expect((await updateCartItem(vegetarian, { dish_id: "D0002", quantity: 0 })).items).toHaveLength(0);
  });
  it("refuses restaurants in another city", async () => {
    await expect(addToCart(await newUser({ city: "Delhi" }), { dish_id: "D0001" })).rejects.toMatchObject({ code: "OUT_OF_DELIVERY_AREA" });
  });
});

describe("orders", () => {
  it("move forward with time and can be cancelled only early", async () => {
    const user = await newUser();
    const { order_id } = await order(user);
    inTheFuture(20);
    expect((await trackOrder(user, order_id)).status).toBe("ACCEPTED");
    inTheFuture(100);
    const cooking = await trackOrder(user, order_id);
    expect(["PREPARING", "OUT_FOR_DELIVERY"]).toContain(cooking.status);
    await expect(cancelOrder(user, order_id)).rejects.toMatchObject({ code: "CANNOT_CANCEL" });
    inTheFuture(3600);
    const done = await trackOrder(user, order_id);
    expect(done.history.map((e) => e.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
  });
  it("stay cancelled", async () => {
    const user = await newUser();
    const { order_id } = await order(user);
    await cancelOrder(user, order_id);
    inTheFuture(3600);
    expect((await trackOrder(user, order_id)).status).toBe("CANCELLED");
  });
  it("teach us the usual dish", async () => {
    const user = await newUser();
    await order(user, "D0003");
    await order(user, "D0001");
    await order(user, "D0001");
    expect((await usualDishes(user))[0]).toMatchObject({ dish_id: "D0001", times_ordered: 2 });
  });
});

describe("accounts", () => {
  it("sign up, log in, and refuse a wrong password", async () => {
    const email = `test-${Date.now()}@example.com`;
    await signUp({ name: "Asha", email, password: "correct horse", diet: "jain", city: "Mumbai", area: "Bandra" });
    expect((await logIn(email.toUpperCase(), "correct horse")).profile.address.area).toBe("Bandra");
    await expect(logIn(email, "wrong")).rejects.toMatchObject({ code: "BAD_LOGIN" });
    await expect(signUp({ name: "Copy", email, password: "correct horse" })).rejects.toMatchObject({ code: "EMAIL_TAKEN" });
    await User.deleteOne({ email });
  });
  it("store only a hash of each token", async () => {
    const user = await newUser();
    const { token } = await issueToken(user._id, "mcp", "test");
    expect((await userFromToken(token))?.user._id).toBe(user._id);
    expect(JSON.stringify(await User.db.collection("tokens").find({ userId: user._id }).toArray())).not.toContain(token);
  });
  it("refuse an allergen we have no data for", () => {
    expect(() => buildProfile({ allergens: ["sesame"] })).toThrow(/no data/);
  });
});

describe("search explains itself", () => {
  it("says when the food exists but is unsafe, and when a restaurant is in another city", async () => {
    const { searchRestaurants } = await import("../server/services/catalog.js");
    const user = await newUser({ city: "Bengaluru", diet: "veg", allergens: ["peanut"] });
    expect((await searchRestaurants(user.profile, { query: "lemon rice" })).requested_food_unsafe).toContain("peanut");
    expect((await searchRestaurants(user.profile, { query: "Chaat Point 23" })).notes.join(" ")).toContain("is in Pune");
  });
});
