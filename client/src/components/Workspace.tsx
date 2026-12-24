import type { UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";
import { allergenName, api, dietName, rupees } from "../api";
import type { Cart, Options, User } from "../types";
import { CartPanel } from "./CartPanel";
import { Chat } from "./Chat";
import { ConnectDialog } from "./ConnectDialog";
import { OrdersDialog } from "./OrdersDialog";
import { ProfileDialog } from "./ProfileDialog";

interface Props {
  user: User;
  messages: UIMessage[];
  hasModel: boolean;
  options: Options;
  onUser: (user: User) => void;
  onLogOut: () => void;
}

export function Workspace({ user, messages, hasModel, options, onUser, onLogOut }: Props) {
  const [cart, setCart] = useState<Cart | null>(null);
  const [open, setOpen] = useState<"profile" | "connect" | "orders" | "cart" | null>(null);
  const [chatKey, setChatKey] = useState(0);
  const [history, setHistory] = useState(messages);
  const refreshCart = useCallback(() => void api<Cart>("/cart").then(setCart).catch(() => {}), []);
  // Genie saves an allergy said in the chat to the profile. Show it in the header straight away.
  const afterTurn = () => {
    refreshCart();
    api<User>("/me").then((fresh) => fresh.profile.allergens.length !== user.profile.allergens.length && onUser(fresh)).catch(() => {});
  };
  useEffect(refreshCart, [refreshCart, user]);

  // Lets the cart ask Genie for a review, so there is only one way to place an order.
  const askGenie = useRef<(text: string) => void>(() => {});
  const review = () => {
    setOpen(null);
    askGenie.current("Review my order");
  };

  const { diet, allergens, area } = user.profile;
  const newChat = async () => {
    await api("/chat", { method: "DELETE" });
    setHistory([]);
    setChatKey((key) => key + 1);
  };
  const close = () => setOpen(null);

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-0 bg-leaf sm:gap-x-5 px-4 py-2 text-white lg:px-6">
        <h1 className="font-display text-xl font-bold">Twiggy Genie</h1>
        <button className="order-last flex w-full items-center gap-2 rounded-md py-1 text-left text-white/90 underline-offset-4 hover:underline sm:order-none sm:w-auto" onClick={() => setOpen("profile")}>
          <span className="truncate">{dietName[diet]}{allergens.length > 0 && `, no ${allergens.map(allergenName).join(" or ")}`}, delivering to {area}</span>
        </button>
        <nav className="ml-auto flex font-medium sm:gap-1">
          <button className="min-h-10 rounded-md px-2 sm:px-2.5 hover:bg-leaf-deep" onClick={newChat}>New chat</button>
          <button className="min-h-10 rounded-md px-2 sm:px-2.5 hover:bg-leaf-deep" onClick={() => setOpen("orders")}>Orders</button>
          <button className="hidden min-h-10 rounded-md px-2 sm:px-2.5 hover:bg-leaf-deep sm:block" onClick={() => setOpen("connect")}>Connect AI apps</button>
          <button className="min-h-10 rounded-md px-2 sm:px-2.5 hover:bg-leaf-deep" onClick={onLogOut}>Log out</button>
        </nav>
      </header>

      <div className="flex min-h-0 flex-1">
        <Chat key={chatKey} user={user} initialMessages={history} hasModel={hasModel} onCartChange={refreshCart} onTurnEnd={afterTurn} sendRef={askGenie} />
        <aside className="hidden w-[22rem] shrink-0 overflow-y-auto border-l border-steel-dark p-5 lg:block" aria-label="Your cart">
          <CartPanel cart={cart} onChange={setCart} onReview={review} />
        </aside>
      </div>

      {cart && cart.item_count > 0 && (
        <button className="flex items-center justify-between bg-leaf-deep px-4 py-3 font-semibold text-white lg:hidden" onClick={() => setOpen("cart")}>
          <span>{cart.item_count} in your cart</span>
          <span className="numbers">{rupees(cart.total)}, view</span>
        </button>
      )}

      {open === "cart" && (
        <div className="fixed inset-0 z-10 flex flex-col justify-end bg-leaf-deep/55 lg:hidden" onClick={close}>
          <div className="max-h-[80dvh] overflow-y-auto rounded-t-2xl bg-steel p-5" onClick={(e) => e.stopPropagation()}>
            <CartPanel cart={cart} onChange={setCart} onReview={review} />
            <button className="btn btn-plain mt-4 w-full" onClick={close}>Back to chat</button>
          </div>
        </div>
      )}
      {open === "profile" && <ProfileDialog user={user} options={options} onClose={close} onSaved={onUser} />}
      {open === "connect" && <ConnectDialog onClose={close} />}
      {open === "orders" && <OrdersDialog onClose={close} />}
    </div>
  );
}
