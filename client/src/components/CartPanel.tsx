import { useState } from "react";
import { api, messageOf, rupees } from "../api";
import type { Cart } from "../types";
import { VegMark } from "./VegMark";

/** The running ticket. Updates while Genie works, and can be edited by hand. */
export function CartPanel({ cart, onChange, onReview }: { cart: Cart | null; onChange: (cart: Cart) => void; onReview: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<Cart>) => {
    setBusy(true);
    setError("");
    try {
      onChange(await work());
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setBusy(false);
    }
  };
  const setQuantity = (dishId: string, quantity: number) => run(() => api<Cart>(`/cart/items/${dishId}`, { method: "PATCH", body: { quantity } }));

  if (!cart || cart.items.length === 0) {
    return (
      <div className="ticket px-5 pt-5">
        <h2 className="font-display text-2xl font-bold">Your cart</h2>
        <p className="mt-1 text-soft">Nothing here yet. Tell Genie what you feel like eating.</p>
        {error && <p role="alert" className="mt-3 text-chilli">{error}</p>}
      </div>
    );
  }

  return (
    <div className="ticket px-5 pt-5" aria-busy={busy}>
      <h2 className="font-display text-2xl leading-tight font-bold">{cart.restaurant?.name}</h2>
      <p className="text-soft">Arrives in about {cart.eta_minutes} min</p>
      <ul className="my-4 divide-y divide-dashed divide-steel-dark border-y border-dashed border-steel-dark">
        {cart.items.map((item) => (
          <li key={`${item.dish_id}-${item.quantity}`} className="stamped py-3">
            <div className="flex gap-2">
              <VegMark type={item.veg_type} />
              <span className="flex-1 leading-snug font-semibold">{item.name}</span>
              <span className="numbers font-semibold">{rupees(item.line_total)}</span>
            </div>
            <div className="mt-2 ml-6 flex items-center gap-1">
              <button className="btn btn-plain size-10 min-h-0 p-0 text-xl" disabled={busy} aria-label={item.quantity === 1 ? `Remove ${item.name}` : `One less ${item.name}`} onClick={() => setQuantity(item.dish_id, item.quantity - 1)}>−</button>
              <span className="numbers w-9 text-center font-semibold" aria-label="Quantity">{item.quantity}</span>
              <button className="btn btn-plain size-10 min-h-0 p-0 text-xl" disabled={busy || item.quantity >= 20} aria-label={`One more ${item.name}`} onClick={() => setQuantity(item.dish_id, item.quantity + 1)}>+</button>
            </div>
          </li>
        ))}
      </ul>
      <div className="flex items-baseline justify-between text-xl font-bold"><span>Total</span><span className="numbers">{rupees(cart.total)}</span></div>
      {cart.over_budget && <p className="mt-1 text-chilli">Over your usual {rupees(cart.default_budget!)}</p>}
      {cart.problems.map((problem) => <p key={problem} className="mt-2 rounded-lg bg-chilli-pale px-3 py-2 text-chilli">{problem}</p>)}
      {error && <p role="alert" className="mt-2 text-chilli">{error}</p>}
      <p className="mt-1 text-soft">To {cart.deliver_to}</p>
      <button className="btn btn-main mt-4 w-full" disabled={busy || cart.problems.length > 0} onClick={onReview}>Review order</button>
      <button className="mt-2 min-h-10 font-semibold text-soft underline underline-offset-4 hover:text-chilli" disabled={busy} onClick={() => run(() => api<Cart>("/cart", { method: "DELETE" }))}>Empty the cart</button>
    </div>
  );
}
