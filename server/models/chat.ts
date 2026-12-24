import { Schema, model } from "mongoose";
import type { FoodProfile } from "../domain/diet.js";

/** What Genie is waiting for a yes to. Written only by our code, never by the model. */
export interface PendingYes {
  kind: "place_order" | "accept_limit";
  confirmationId?: string;
}

export interface ChatDoc {
  _id: string; // the user id: one conversation per user
  messages: unknown[];
  pending: PendingYes | null;
  /** True when Genie's last reply was a clarifying question. */
  justAsked: boolean;
  /** Budget the user gave in this conversation, until an order is placed. */
  budget?: number | null;
  /** Diet limits the user mentioned in this conversation. Added to the profile, never replacing it. */
  restrictions?: Partial<FoodProfile>;
}

export const Chat = model<ChatDoc>(
  "Chat",
  new Schema<ChatDoc>(
    {
      _id: String,
      messages: { type: Schema.Types.Mixed, default: [] },
      pending: { type: Schema.Types.Mixed, default: null },
      justAsked: { type: Boolean, default: false },
      budget: { type: Number, default: null },
      restrictions: { type: Schema.Types.Mixed, default: {} },
    },
    { timestamps: true, minimize: false },
  ),
);
