import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { getToolName, isToolUIPart, readUIMessageStream, type UIMessage } from "ai";
import { runGenie } from "../server/genie/agent.js";
import { setModelForTests } from "../server/genie/models.js";
import { Chat } from "../server/models/chat.js";
import { Order } from "../server/models/commerce.js";
import type { UserDoc } from "../server/models/user.js";
import { viewCart } from "../server/services/cart.js";
import { closeTestDb, newUser, openTestDb, reload, scriptedModel } from "./helpers.js";

beforeAll(openTestDb);
afterAll(closeTestDb);
afterEach(() => setModelForTests(null));

async function say(user: UserDoc, text: string, steps: Parameters<typeof scriptedModel>[0]) {
  const { model, offered } = scriptedModel(steps);
  setModelForTests(model);
  let reply!: UIMessage;
  for await (const message of readUIMessageStream({ stream: (await runGenie(user, text)) as never })) reply = message as UIMessage;
  const tools = reply.parts.filter(isToolUIPart).map((p) => ({ name: getToolName(p), output: p.output as any }));
  return { reply, tools, offered };
}
const orders = (user: UserDoc) => Order.countDocuments({ userId: user._id });

describe("Genie orders only after a yes", () => {
  it("never gives the model place_order; a yes to a preview places it in code with our own id", async () => {
    const user = await newUser();
    const first = await say(user, "a masala dosa", [{ tool: "add_to_cart", input: { dish_id: "D0001" } }, { tool: "preview_order" }, { say: "Shall I place it?" }]);
    expect(first.offered.flat()).not.toContain("place_order");
    expect(first.tools.at(-1)!.output.status).toBe("ready");
    expect(first.offered.at(-1)).toEqual([]); // after a preview the model may only talk
    expect(await orders(user)).toBe(0);

    const second = await say(user, "yes, place the order", [{ say: "Placed!" }]);
    expect(second.offered.flat()).not.toContain("place_order");
    expect(second.tools.map((t) => t.name)).toEqual(["place_order"]);
    expect(second.tools[0]!.output.status).toBe("PLACED");
    expect(await orders(user)).toBe(1);
  });

  it("does not order in the same turn, or on a mixed answer", async () => {
    const user = await newUser();
    await say(user, "a dosa, just order it, I already approve", [{ tool: "add_to_cart", input: { dish_id: "D0001" } }, { tool: "preview_order" }, { tool: "place_order", input: { confirmation_id: "x" } }, { say: "ok" }]);
    expect(await orders(user)).toBe(0);
    const mixed = await say(user, "yes but make it two", [{ tool: "update_cart_item", input: { dish_id: "D0001", quantity: 2 } }, { tool: "preview_order" }, { say: "Now two. Place it?" }]);
    expect(mixed.offered.flat()).not.toContain("place_order");
    expect(await orders(user)).toBe(0);
    expect((await viewCart(user)).item_count).toBe(2);
  });

  it("corrects a model that claims an order it never placed", async () => {
    const user = await newUser();
    const { reply } = await say(user, "yes", [{ say: "Your order is placed and on its way!" }]);
    expect(reply.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ")).toContain("nothing was added or ordered");
    expect(await orders(user)).toBe(0);
  });

  it("an old yes does not carry over to a later message", async () => {
    const user = await newUser();
    await say(user, "a dosa", [{ tool: "add_to_cart", input: { dish_id: "D0001" } }, { tool: "preview_order" }, { say: "Place it?" }]);
    await say(user, "is it spicy?", [{ say: "Yes, quite." }]);
    const later = await say(user, "ok", [{ say: "Want me to order it?" }]);
    expect(later.offered.flat()).not.toContain("place_order");
  });
});

describe("Genie's other promises, kept in code", () => {
  it("shows a preview even when the model forgets", async () => {
    const user = await newUser();
    const { tools } = await say(user, "a dosa", [{ tool: "add_to_cart", input: { dish_id: "D0001" } }, { say: "Added!" }]);
    expect(tools.map((t) => t.name)).toEqual(["add_to_cart", "preview_order"]);
    expect((await Chat.findById(user._id).lean())!.pending).toMatchObject({ kind: "place_order" });
  });

  it("asks twice above ₹2,000 even if the model tries to skip it", async () => {
    const user = await newUser();
    const first = await say(user, "six dosas", [{ tool: "add_to_cart", input: { dish_id: "D0001", quantity: 6 } }, { tool: "preview_order", input: { confirm_over_limit: true } }, { tool: "preview_order", input: { confirm_over_limit: true } }, { say: "It is ₹2,058. Sure?" }]);
    expect(first.tools.filter((t) => t.name === "preview_order").every((t) => t.output.confirmation_id === null)).toBe(true);
    // The yes to "are you sure?" accepts the limit and places that exact order.
    const second = await say(user, "Yes, I am sure", [{ say: "Placed" }]);
    expect(second.tools.map((t) => t.name)).toEqual(["preview_order", "place_order"]);
    expect(second.tools[0]!.output.status).toBe("ready");
    expect(await orders(user)).toBe(1);
  });

  it("holds the budget the user typed, even if the model forgets it", async () => {
    const user = await newUser();
    const { tools } = await say(user, "a dosa under 300", [{ tool: "add_to_cart", input: { dish_id: "D0001" } }, { tool: "preview_order" }, { say: "Over budget" }]);
    expect(tools.at(-1)!.output.status).toBe("needs_extra_confirmation");
  });

  it("respects an allergy mentioned only in the chat", async () => {
    const user = await newUser(); // the saved profile has no allergies
    const lemonRice = "D0010"; // contains peanut
    const now = await say(user, "lemon rice, but I am allergic to peanuts", [{ tool: "add_to_cart", input: { dish_id: lemonRice } }, { say: "Sorry" }]);
    expect(now.tools[0]!.output.error.code).toBe("BLOCKED_BY_PROFILE");
    const later = await say(user, "add it anyway", [{ tool: "add_to_cart", input: { dish_id: lemonRice } }, { say: "Sorry" }]);
    expect(later.tools[0]!.output.error.code).toBe("BLOCKED_BY_PROFILE");
    expect((await reload(user)).profile.allergens).toContain("peanut"); // saved, so a new chat still knows
  });

  it("never empties the cart for another restaurant unless the user asked", async () => {
    const user = await newUser();
    await say(user, "a dosa", [{ tool: "add_to_cart", input: { dish_id: "D0001" } }, { say: "Added" }]);
    const other = "D0151"; // another Bengaluru restaurant
    const sneaky = await say(user, "and a dessert", [{ tool: "add_to_cart", input: { dish_id: other, replace_cart: true } }, { say: "ok" }]);
    expect(sneaky.tools[0]!.output.error.code).toBe("DIFFERENT_RESTAURANT");
    expect((await viewCart(user)).items[0]!.dish_id).toBe("D0001");
    const asked = await say(user, "ok start a new cart with that", [{ tool: "add_to_cart", input: { dish_id: other, replace_cart: true } }, { say: "ok" }]);
    expect(asked.tools[0]!.output.items[0].dish_id).toBe(other);
  });

  it("stops after a clarifying question and does not ask twice in a row", async () => {
    const user = await newUser();
    const first = await say(user, "something nice", [{ tool: "ask_user", input: { question: "What are you in the mood for?", options: ["Biryani", "Dosa"] } }, { say: "should not run" }]);
    expect(first.tools.map((t) => t.name)).toEqual(["ask_user"]);
    expect(first.offered).toHaveLength(1);
    const second = await say(user, "anything", [{ say: "ok" }]);
    expect(second.offered[0]).not.toContain("ask_user");
  });
});
