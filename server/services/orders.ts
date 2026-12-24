import { AppError } from "../lib/errors.js";
import { CANCELLABLE, TERMINAL, eventsUntil } from "../domain/lifecycle.js";
import { Order, type OrderDoc } from "../models/commerce.js";
import type { UserDoc } from "../models/user.js";

const MESSAGES: Record<OrderDoc["status"], string> = {
  PLACED: "Order sent. Waiting for the restaurant to accept it.",
  ACCEPTED: "The restaurant accepted the order.",
  PREPARING: "The food is being prepared.",
  OUT_FOR_DELIVERY: "The rider is on the way.",
  DELIVERED: "Delivered. Enjoy the meal!",
  CANCELLED: "This order was cancelled.",
};

export function orderView(order: OrderDoc) {
  return {
    order_id: order._id,
    status: order.status,
    message: MESSAGES[order.status],
    restaurant: { restaurant_id: order.restaurantId, name: order.restaurantName },
    items: order.lines.map((l) => ({ dish_id: l.dishId, name: l.name, quantity: l.quantity, unit_price: l.unitPrice, line_total: l.unitPrice * l.quantity })),
    total: order.total,
    currency: "INR" as const,
    eta_minutes: order.etaMinutes,
    deliver_to: [order.address.line, order.address.area, order.address.city].filter(Boolean).join(", "),
    can_cancel: CANCELLABLE.includes(order.status),
    history: order.history.map((e) => ({ status: e.status, at: new Date(e.at).toISOString() })),
    placed_at: new Date(order.createdAt).toISOString(),
  };
}

export type OrderView = ReturnType<typeof orderView>;

/** Moves the stored order forward to where the simulator says it is now. */
async function catchUp(order: OrderDoc): Promise<OrderDoc> {
  if (TERMINAL.includes(order.status)) return order;
  const due = eventsUntil(order.plan, new Date());
  if (due.length <= order.history.length) return order;
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status }, // loses politely if someone cancelled meanwhile
    { $set: { history: due, status: due.at(-1)!.status } },
    { returnDocument: "after", lean: true },
  );
  return (updated ?? (await Order.findById(order._id).lean())) as OrderDoc;
}

/** Other people's orders look exactly like orders that do not exist. */
async function findOrder(user: UserDoc, orderId?: string) {
  const order = (await (orderId ? Order.findOne({ _id: orderId.trim(), userId: user._id }) : Order.findOne({ userId: user._id }).sort({ createdAt: -1 })).lean()) as OrderDoc | null;
  if (!order) throw new AppError("ORDER_NOT_FOUND", orderId ? `There is no order "${orderId}".` : "There are no orders yet.", 404);
  return catchUp(order);
}

export const trackOrder = async (user: UserDoc, orderId?: string) => orderView(await findOrder(user, orderId));

export async function cancelOrder(user: UserDoc, orderId: string) {
  const order = await findOrder(user, orderId);
  const cancelled = (await Order.findOneAndUpdate(
    { _id: order._id, status: { $in: CANCELLABLE } },
    { $set: { status: "CANCELLED" }, $push: { history: { status: "CANCELLED", at: new Date() } } },
    { returnDocument: "after", lean: true },
  )) as OrderDoc | null;
  if (!cancelled) {
    const why = order.status === "CANCELLED" ? "it is already cancelled" : `it is already ${order.status.toLowerCase().replaceAll("_", " ")}`;
    throw new AppError("CANNOT_CANCEL", `This order cannot be cancelled: ${why}.`, 409, "Orders can be cancelled until the restaurant starts preparing them.");
  }
  return orderView(cancelled);
}

export async function listOrders(user: UserDoc, limit = 10) {
  const orders = (await Order.find({ userId: user._id }).sort({ createdAt: -1 }).limit(limit).lean()) as OrderDoc[];
  return Promise.all(orders.map(async (o) => orderView(await catchUp(o))));
}

/** "Your usual": dishes this user ordered most, from orders that were not cancelled. */
export async function usualDishes(user: UserDoc, limit = 5) {
  return Order.aggregate<{ dish_id: string; name: string; restaurant_id: string; restaurant: string; times_ordered: number; usual_quantity: number }>([
    { $match: { userId: user._id, status: { $ne: "CANCELLED" } } },
    { $sort: { createdAt: -1 } },
    { $limit: 50 },
    { $unwind: "$lines" },
    { $group: { _id: "$lines.dishId", name: { $first: "$lines.name" }, restaurant_id: { $first: "$restaurantId" }, restaurant: { $first: "$restaurantName" }, times_ordered: { $sum: 1 }, usual_quantity: { $first: "$lines.quantity" }, last: { $max: "$createdAt" } } },
    { $sort: { times_ordered: -1, last: -1 } },
    { $limit: limit },
    { $project: { _id: 0, dish_id: "$_id", name: 1, restaurant_id: 1, restaurant: 1, times_ordered: 1, usual_quantity: 1 } },
  ]);
}
