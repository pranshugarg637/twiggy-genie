import { config } from "../config.js";
import { randomId } from "../lib/crypto.js";
import { AppError } from "../lib/errors.js";
import { planOrder } from "../domain/lifecycle.js";
import { Cart, Confirmation, Order, type ConfirmationDoc } from "../models/commerce.js";
import type { UserDoc } from "../models/user.js";
import { buildCart } from "./cart.js";
import { orderView } from "./orders.js";

const ASK_VALID_MS = 15 * 60_000;
const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

/**
 * Step 1 of ordering. Shows the exact order and issues a confirmation id.
 *
 * Over the limit it issues NO id the first time. The caller has to ask the
 * user again and repeat the call with confirm_over_limit. Sending that flag
 * straight away does not help: it only counts after we asked about this cart.
 */
export async function previewOrder(user: UserDoc, input: { max_total?: number; confirm_over_limit?: boolean } = {}) {
  const { cart, lines, hash, view } = await buildCart(user);
  if (lines.length === 0) throw new AppError("CART_EMPTY", "The cart is empty.", 409, "Add a dish with add_to_cart first.");
  if (view.problems.length > 0) {
    throw new AppError("CART_BLOCKED", `This cart cannot be ordered. ${view.problems.join(" ")}`, 422, "Remove those dishes with update_cart_item (quantity 0) and offer alternatives.");
  }

  // The lower of the two budgets counts: a caller can tighten the profile's budget, not raise it.
  const budget = Math.min(user.profile.defaultBudget ?? Infinity, input.max_total ?? Infinity);
  const reasons: string[] = [];
  if (view.total > config.largeOrderLimit) reasons.push(`${rupees(view.total)} is above the ${rupees(config.largeOrderLimit)} large-order limit`);
  if (view.total > budget) reasons.push(`${rupees(view.total)} is above the ${rupees(budget)} budget`);

  const askedBefore = cart.limitAsk?.cartHash === hash && Date.now() - cart.limitAsk.at.getTime() < ASK_VALID_MS;
  if (reasons.length > 0 && !(input.confirm_over_limit && askedBefore)) {
    await Cart.updateOne({ _id: user._id }, { $set: { limitAsk: { cartHash: hash, at: new Date() } } });
    return {
      status: "needs_extra_confirmation" as const,
      confirmation_id: null,
      expires_at: null,
      cart: view,
      extra_confirmation_reasons: reasons,
      next_step: `Not ready to order: ${reasons.join(", and ")}. Ask the user if they really want this. Only if they say yes, call preview_order again with confirm_over_limit=true.`,
    };
  }

  // Only the newest preview can be ordered.
  await Confirmation.updateMany({ userId: user._id, status: "active" }, { $set: { status: "replaced" } });
  const expiresAt = new Date(Date.now() + config.confirmationTtlMs);
  const confirmation = await Confirmation.create({ _id: randomId("cnf", 18), userId: user._id, cartHash: hash, total: view.total, limitAccepted: reasons.length > 0, expiresAt });
  return {
    status: "ready" as const,
    confirmation_id: confirmation._id,
    expires_at: expiresAt.toISOString(),
    cart: view,
    extra_confirmation_reasons: reasons,
    next_step: "Show this order to the user and wait for a clear yes. Then call place_order with this confirmation_id.",
  };
}

async function explainRefusal(userId: string, id: string): Promise<AppError> {
  const again = "Call preview_order again and show the user the new preview.";
  const existing = (await Confirmation.findOne({ _id: id, userId }).lean()) as ConfirmationDoc | null;
  if (!existing) return new AppError("INVALID_CONFIRMATION", "This confirmation id is not valid.", 403, again);
  if (existing.status === "used") return new AppError("CONFIRMATION_USED", "This confirmation id was already used. No second order was placed.", 409, existing.orderId ? `See order ${existing.orderId} with track_order.` : again);
  if (existing.status === "replaced") return new AppError("CONFIRMATION_REPLACED", "A newer preview replaced this confirmation id.", 409, again);
  return new AppError("CONFIRMATION_EXPIRED", "This confirmation id has expired.", 410, again);
}

/**
 * Step 2. The id is used up by one atomic database update, so of two requests
 * at the same moment exactly one wins. We claim first and check afterwards: if
 * a check fails the id is gone and the user simply gets a new preview.
 */
export async function placeOrder(user: UserDoc, confirmationId: string) {
  const id = confirmationId.trim();
  const claimed = (await Confirmation.findOneAndUpdate(
    { _id: id, userId: user._id, status: "active", expiresAt: { $gt: new Date() } },
    { $set: { status: "used" } },
    { returnDocument: "after", lean: true },
  )) as ConfirmationDoc | null;
  if (!claimed) throw await explainRefusal(user._id, id);

  const { cart, restaurant, lines, hash, view, travel, maxPrep } = await buildCart(user);
  if (hash !== claimed.cartHash) {
    throw new AppError("CART_CHANGED", "The cart, a price or the address changed after the preview. Nothing was ordered.", 409, "Call preview_order again and show the user the new preview.");
  }
  if (view.problems.length > 0) throw new AppError("CART_BLOCKED", `Nothing was ordered. ${view.problems.join(" ")}`, 422);
  if (view.total > config.largeOrderLimit && !claimed.limitAccepted) throw new AppError("LIMIT_NOT_ACCEPTED", "The large-order limit was not confirmed. Nothing was ordered.", 422);

  const now = new Date();
  const order = await Order.create({
    _id: randomId("ord", 8),
    userId: user._id,
    confirmationId: id,
    restaurantId: restaurant!._id,
    restaurantName: restaurant!.name,
    lines: lines.map(({ dish, quantity }) => ({ dishId: dish._id, name: dish.name, quantity, unitPrice: dish.price })),
    total: view.total,
    address: user.profile.address,
    etaMinutes: view.eta_minutes!,
    status: "PLACED",
    history: [{ status: "PLACED", at: now }],
    plan: planOrder(now, maxPrep, travel),
  });
  await Promise.all([
    Confirmation.updateOne({ _id: id }, { $set: { orderId: order._id } }),
    // Clear the cart only if it is still the one that was ordered.
    Cart.updateOne({ _id: user._id, version: cart.version }, { $set: { items: [], restaurantId: null, limitAsk: null }, $inc: { version: 1 } }),
  ]);
  return orderView(order.toObject());
}
