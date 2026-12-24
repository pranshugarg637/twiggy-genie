import { config } from "../config.js";
import { AppError } from "../lib/errors.js";
import { sha256 } from "../lib/crypto.js";
import { findConflicts } from "../domain/diet.js";
import { distanceKm, etaMinutes, travelMinutes } from "../domain/places.js";
import { Dish, Restaurant, type DishDoc, type RestaurantDoc } from "../models/catalog.js";
import { Cart, type CartDoc, type CartItem } from "../models/commerce.js";
import type { UserDoc } from "../models/user.js";
import { getDish, getRestaurant } from "./catalog.js";

export const MAX_PER_DISH = 20;

type CartState = Pick<CartDoc, "restaurantId" | "items">;

async function loadCart(userId: string): Promise<CartDoc> {
  return (await Cart.findOneAndUpdate({ _id: userId }, { $setOnInsert: { items: [], version: 0 } }, { upsert: true, returnDocument: "after", lean: true })) as CartDoc;
}

/** Read, change, write only if nobody else wrote in between. Assistants often call tools in parallel. */
async function changeCart(userId: string, change: (cart: CartState) => CartState) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const cart = await loadCart(userId);
    const next = change({ restaurantId: cart.restaurantId, items: cart.items });
    const saved = await Cart.updateOne(
      { _id: userId, version: cart.version },
      { $set: { items: next.items, restaurantId: next.items.length ? next.restaurantId : null }, $inc: { version: 1 } },
    );
    if (saved.modifiedCount === 1) return;
  }
  throw new AppError("CART_BUSY", "The cart is being changed by another request.", 409, "Try again.");
}

function assertDeliverable(restaurant: RestaurantDoc, user: UserDoc) {
  if (!restaurant.isOpen) {
    throw new AppError("RESTAURANT_CLOSED", `${restaurant.name} is closed and cannot take orders.`, 409, "Suggest a similar dish from an open restaurant.");
  }
  if (distanceKm(user.profile.address, restaurant) > config.maxDeliveryKm) {
    throw new AppError("OUT_OF_DELIVERY_AREA", `${restaurant.name} is in ${restaurant.city} and does not deliver to ${user.profile.address.city}.`, 409, "Search again: results only contain restaurants that deliver to this user.");
  }
}

function assertSafe(dish: DishDoc, user: UserDoc) {
  const conflicts = findConflicts(dish, user.profile);
  if (conflicts.length > 0) {
    throw new AppError(
      "BLOCKED_BY_PROFILE",
      `${dish.name} was not added: ${conflicts.join(", ")}.`,
      422,
      "This rule comes from the user's saved profile and cannot be overridden from a chat or a tool. Offer a safe alternative.",
      { dish_id: dish._id, conflicts },
    );
  }
}

function assertQuantity(quantity: number) {
  if (quantity > MAX_PER_DISH) throw new AppError("QUANTITY_TOO_LARGE", `At most ${MAX_PER_DISH} of one dish per order.`, 422, "Ask the user for a smaller quantity.");
}

export async function addToCart(user: UserDoc, input: { dish_id: string; quantity?: number; replace_cart?: boolean }) {
  const quantity = input.quantity ?? 1;
  const dish = await getDish(input.dish_id);
  const restaurant = await getRestaurant(dish.restaurantId);
  assertSafe(dish, user);
  assertDeliverable(restaurant, user);

  await changeCart(user._id, (cart) => {
    const otherRestaurant = cart.items.length > 0 && cart.restaurantId !== restaurant._id;
    if (otherRestaurant && !input.replace_cart) {
      throw new AppError("DIFFERENT_RESTAURANT", "The cart already has food from another restaurant. One order can only come from one restaurant.", 409, "Ask the user, then call again with replace_cart=true to start a new cart.");
    }
    const items: CartItem[] = otherRestaurant ? [] : cart.items.map(({ dishId, quantity }) => ({ dishId, quantity }));
    const existing = items.find((item) => item.dishId === dish._id);
    assertQuantity((existing?.quantity ?? 0) + quantity);
    if (existing) existing.quantity += quantity;
    else items.push({ dishId: dish._id, quantity });
    return { restaurantId: restaurant._id, items };
  });
  return viewCart(user);
}

/** Sets an exact quantity. Zero removes the dish. */
export async function updateCartItem(user: UserDoc, input: { dish_id: string; quantity: number }) {
  const dishId = input.dish_id.trim().toUpperCase();
  assertQuantity(input.quantity);
  if (input.quantity > 0) assertSafe(await getDish(dishId), user);
  await changeCart(user._id, (cart) => {
    if (!cart.items.some((item) => item.dishId === dishId)) {
      throw new AppError("NOT_IN_CART", `Dish "${input.dish_id}" is not in the cart.`, 404, "Call view_cart to see what is in it, or add_to_cart to add it.");
    }
    return {
      restaurantId: cart.restaurantId,
      items: cart.items.map((item) => ({ dishId: item.dishId, quantity: item.dishId === dishId ? input.quantity : item.quantity })).filter((item) => item.quantity > 0),
    };
  });
  return viewCart(user);
}

export async function clearCart(user: UserDoc) {
  await changeCart(user._id, () => ({ restaurantId: null, items: [] }));
  return viewCart(user);
}

/**
 * Builds the cart from current prices and re-checks every rule each time, so a
 * profile changed after adding, or a restaurant that has closed, is still caught.
 */
export async function buildCart(user: UserDoc) {
  const cart = await loadCart(user._id);
  const [restaurant, dishes] = await Promise.all([
    cart.restaurantId ? (Restaurant.findById(cart.restaurantId).lean() as Promise<RestaurantDoc | null>) : null,
    Dish.find({ _id: { $in: cart.items.map((i) => i.dishId) } }).lean() as Promise<DishDoc[]>,
  ]);
  const byId = new Map(dishes.map((d) => [d._id, d]));
  const problems: string[] = [];
  const lines = [];

  for (const { dishId, quantity } of cart.items) {
    const dish = byId.get(dishId);
    if (!dish) {
      problems.push(`${dishId} is no longer on the menu.`);
      continue;
    }
    const conflicts = findConflicts(dish, user.profile);
    if (conflicts.length > 0) problems.push(`${dish.name}: ${conflicts.join(", ")}.`);
    lines.push({ dish, quantity });
  }

  const km = restaurant ? distanceKm(user.profile.address, restaurant) : 0;
  if (restaurant && !restaurant.isOpen) problems.push(`${restaurant.name} is closed.`);
  if (restaurant && km > config.maxDeliveryKm) problems.push(`${restaurant.name} does not deliver to ${user.profile.address.city}.`);

  const total = lines.reduce((sum, l) => sum + l.dish.price * l.quantity, 0);
  const { address, defaultBudget } = user.profile;
  const maxPrep = Math.max(0, ...lines.map((l) => l.dish.prepMinutes));

  // The fingerprint of exactly what the user will be shown. Any change gives a new one.
  const hash = sha256(JSON.stringify([cart.restaurantId, lines.map((l) => [l.dish._id, l.quantity, l.dish.price]).sort(), address]));

  const view = {
    restaurant: restaurant && { restaurant_id: restaurant._id, name: restaurant.name, is_open: restaurant.isOpen },
    items: lines.map(({ dish, quantity }) => ({
      dish_id: dish._id,
      name: dish.name,
      quantity,
      unit_price: dish.price,
      line_total: dish.price * quantity,
      veg_type: dish.vegType,
      spice_level: dish.spiceLevel,
      allergens: dish.allergens ?? [],
    })),
    item_count: lines.reduce((sum, l) => sum + l.quantity, 0),
    total,
    currency: "INR" as const,
    eta_minutes: lines.length > 0 ? etaMinutes([maxPrep], km) : null,
    deliver_to: [address.line, address.area, address.city].filter(Boolean).join(", "),
    default_budget: defaultBudget,
    over_budget: defaultBudget !== null && total > defaultBudget,
    problems,
  };
  return { cart, restaurant, lines, hash, view, travel: travelMinutes(km), maxPrep };
}

export type CartView = Awaited<ReturnType<typeof buildCart>>["view"];
export const viewCart = async (user: UserDoc): Promise<CartView> => (await buildCart(user)).view;
