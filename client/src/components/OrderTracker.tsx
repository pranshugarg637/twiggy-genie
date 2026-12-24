import { useEffect, useState } from "react";
import { api, messageOf, rupees } from "../api";
import type { Order, OrderStatus } from "../types";

const STEPS: [OrderStatus, string][] = [
  ["PLACED", "Order sent"],
  ["ACCEPTED", "Restaurant accepted it"],
  ["PREPARING", "Cooking"],
  ["OUT_FOR_DELIVERY", "Rider is on the way"],
  ["DELIVERED", "Delivered"],
];
const isOver = (order: Order) => order.status === "DELIVERED" || order.status === "CANCELLED";
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit" });

/** Live status inside the chat. The server pushes each change, nobody has to ask. */
export function OrderTracker({ initial, onChange }: { initial: Order; onChange?: () => void }) {
  const [order, setOrder] = useState(initial);
  const [error, setError] = useState("");

  useEffect(() => {
    const source = new EventSource(`/api/orders/${initial.order_id}/stream`);
    source.onmessage = (event) => {
      const latest = JSON.parse(event.data) as Order;
      setOrder(latest);
      if (isOver(latest)) source.close(); // otherwise the browser would reconnect for ever
    };
    return () => source.close();
  }, [initial.order_id]);

  const cancel = async () => {
    setError("");
    try {
      setOrder(await api<Order>(`/orders/${order.order_id}/cancel`, { method: "POST" }));
      onChange?.();
    } catch (problem) {
      setError(messageOf(problem));
    }
  };

  const times = new Map(order.history.map((event) => [event.status, event.at]));
  return (
    <section className="w-full max-w-md rounded-xl bg-leaf p-5 text-white" aria-label="Order status">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-display text-xl font-bold">{order.restaurant.name}</h3>
        <span className="numbers font-semibold">{rupees(order.total)}</span>
      </div>
      <p className="text-white/85">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
      <p className="mt-3 text-lg font-semibold" role="status">{order.message}</p>
      {order.status !== "CANCELLED" && (
        <ol className="mt-3 grid gap-1.5">
          {STEPS.map(([status, label]) => {
            const at = times.get(status);
            const current = order.status === status && status !== "DELIVERED";
            return (
              <li key={status} className={`flex items-center gap-3 ${at ? "" : "text-white/60"}`}>
                <span className={`size-3.5 shrink-0 rounded-full border-2 ${at ? "border-turmeric bg-turmeric" : "border-white/50"} ${current ? "blink" : ""}`} />
                <span className="flex-1">{label}</span>
                {at && <time className="numbers text-white/80" dateTime={at}>{clock(at)}</time>}
              </li>
            );
          })}
        </ol>
      )}
      {error && <p role="alert" className="mt-3 rounded-lg bg-chilli-pale px-3 py-2 text-chilli">{error}</p>}
      {order.can_cancel && <button className="mt-3 min-h-10 font-semibold underline underline-offset-4" onClick={cancel}>Cancel order</button>}
    </section>
  );
}
