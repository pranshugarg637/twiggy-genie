import { useEffect, useState } from "react";
import { api, messageOf, rupees } from "../api";
import type { Order } from "../types";
import { Dialog } from "./Dialog";
import { OrderTracker } from "./OrderTracker";

export function OrdersDialog({ onClose }: { onClose: () => void }) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => void api<Order[]>("/orders").then(setOrders).catch((e) => setError(messageOf(e))), []);

  const active = orders?.filter((o) => o.status !== "DELIVERED" && o.status !== "CANCELLED") ?? [];
  const past = orders?.filter((o) => !active.includes(o)) ?? [];
  return (
    <Dialog title="Your orders" onClose={onClose}>
      {error && <p role="alert" className="text-chilli">{error}</p>}
      {orders?.length === 0 && <p className="text-soft">No orders yet. Your first one will show up here.</p>}
      <div className="grid gap-4">{active.map((order) => <OrderTracker key={order.order_id} initial={order} />)}</div>
      <ul className="mt-4 divide-y divide-steel-dark">
        {past.map((order) => (
          <li key={order.order_id} className="flex justify-between gap-4 py-3">
            <span><b className="block">{order.restaurant.name}</b><span className="text-soft">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</span></span>
            <span className="shrink-0 text-right"><b className="numbers block">{rupees(order.total)}</b><span className={order.status === "CANCELLED" ? "text-chilli" : "text-soft"}>{order.status === "CANCELLED" ? "Cancelled" : "Delivered"}</span></span>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
