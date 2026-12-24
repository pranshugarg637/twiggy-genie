import { Schema, model } from "mongoose";
import type { OrderStatus, StatusEvent } from "../domain/lifecycle.js";
import type { Address } from "./user.js";

export interface CartItem {
  dishId: string;
  quantity: number;
}

export interface CartDoc {
  _id: string; // the user id: one cart per user
  restaurantId: string | null;
  items: CartItem[];
  /** Goes up on every change. Two writes at once cannot overwrite each other. */
  version: number;
  /** The last cart we asked "this is over your limit, are you sure?" about. */
  limitAsk?: { cartHash: string; at: Date } | null;
}

const itemSchema = new Schema<CartItem>({ dishId: { type: String, required: true }, quantity: { type: Number, required: true, min: 1 } }, { _id: false });

export const Cart = model<CartDoc>(
  "Cart",
  new Schema<CartDoc>({
    _id: String,
    restaurantId: { type: String, default: null },
    items: { type: [itemSchema], default: [] },
    version: { type: Number, default: 0 },
    limitAsk: { type: new Schema({ cartHash: String, at: Date }, { _id: false }), default: null },
  }),
);

export interface OrderLine {
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

/** Issued by preview_order, used up by place_order. Works once, for one user and one exact cart. */
export interface ConfirmationDoc {
  _id: string;
  userId: string;
  cartHash: string;
  total: number;
  limitAccepted: boolean;
  status: "active" | "used" | "replaced";
  orderId?: string;
  expiresAt: Date;
}

const confirmationSchema = new Schema<ConfirmationDoc>({
  _id: String,
  userId: { type: String, required: true, index: true },
  cartHash: { type: String, required: true },
  total: { type: Number, required: true },
  limitAccepted: { type: Boolean, required: true },
  status: { type: String, enum: ["active", "used", "replaced"], default: "active" },
  orderId: String,
  expiresAt: { type: Date, required: true },
});
// Kept for a day after expiry so we can say "expired" instead of "unknown".
confirmationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 86_400 });

export const Confirmation = model<ConfirmationDoc>("Confirmation", confirmationSchema);

export interface OrderDoc {
  _id: string;
  userId: string;
  confirmationId: string;
  restaurantId: string;
  restaurantName: string;
  lines: OrderLine[];
  total: number;
  address: Address;
  etaMinutes: number;
  status: OrderStatus;
  history: StatusEvent[];
  plan: StatusEvent[];
  createdAt: Date;
}

const eventSchema = new Schema<StatusEvent>({ status: { type: String, required: true }, at: { type: Date, required: true } }, { _id: false });

const orderSchema = new Schema<OrderDoc>(
  {
    _id: String,
    userId: { type: String, required: true },
    // Second lock behind the atomic claim: the database refuses two orders for one confirmation.
    confirmationId: { type: String, required: true, unique: true },
    restaurantId: { type: String, required: true },
    restaurantName: { type: String, required: true },
    lines: [new Schema<OrderLine>({ dishId: String, name: String, quantity: Number, unitPrice: Number }, { _id: false })],
    total: { type: Number, required: true },
    address: { type: Schema.Types.Mixed, required: true },
    etaMinutes: { type: Number, required: true },
    status: { type: String, required: true },
    history: [eventSchema],
    plan: [eventSchema],
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
orderSchema.index({ userId: 1, createdAt: -1 });

export const Order = model<OrderDoc>("Order", orderSchema);
