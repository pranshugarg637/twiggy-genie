import { useEffect, useState } from "react";
import { rupees } from "../api";
import type { Preview } from "../types";
import { VegMark } from "./VegMark";

/** The preview Genie must show before any order. The button simply says yes in the chat. */
export function OrderTicket({ preview, active, onReply }: { preview: Preview; active: boolean; onReply: (text: string) => void }) {
  const { cart } = preview;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [active]);

  const extra = preview.status === "needs_extra_confirmation";
  const expired = !extra && preview.expires_at !== null && now > Date.parse(preview.expires_at);

  return (
    <section className={`ticket w-full max-w-md px-5 pt-4 ${active ? "" : "opacity-70"}`} aria-label="Order preview">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-display text-xl font-bold">{cart.restaurant?.name}</h3>
        <span className="shrink-0 text-soft">{cart.eta_minutes} min</span>
      </div>
      <ul className="my-3 grid gap-1.5 border-y border-dashed border-steel-dark py-3">
        {cart.items.map((item) => (
          <li key={item.dish_id} className="flex gap-2">
            <VegMark type={item.veg_type} />
            <span className="flex-1"><b className="numbers">{item.quantity} ×</b> {item.name}</span>
            <span className="numbers">{rupees(item.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="flex justify-between text-xl font-bold"><span>Total</span><span className="numbers">{rupees(cart.total)}</span></div>
      <p className="text-soft">To {cart.deliver_to}</p>
      {preview.extra_confirmation_reasons.map((reason) => <p key={reason} className="mt-2 rounded-lg bg-turmeric-pale px-3 py-2">{reason}.</p>)}
      {active && (
        <div className="mt-4 flex flex-wrap gap-2">
          {expired ? (
            <button className="btn btn-main" onClick={() => onReply("Show me the order again")}>This preview expired, show it again</button>
          ) : (
            <>
              <button className="btn btn-order" onClick={() => onReply(extra ? "Yes, go ahead" : "Yes, place the order")}>{extra ? "Yes, I am sure" : "Place order"}</button>
              <button className="btn btn-plain" onClick={() => document.getElementById("message")?.focus()}>Change something</button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
