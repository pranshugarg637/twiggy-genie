import { Schema, model } from "mongoose";
import { ALLERGENS, DIETS, type Allergen, type Diet } from "../domain/diet.js";

export interface Address {
  line: string;
  area: string;
  city: string;
  lat: number;
  lng: number;
}

export interface Profile {
  diet: Diet;
  allergens: Allergen[];
  address: Address;
  defaultBudget: number | null;
}

export interface UserDoc {
  _id: string;
  name: string;
  email?: string;
  passwordHash?: string;
  profile: Profile;
  /** Users made by /api/eval/token are temporary and delete themselves. */
  expiresAt?: Date;
  createdAt: Date;
}

const addressSchema = new Schema<Address>(
  { line: { type: String, default: "" }, area: { type: String, required: true }, city: { type: String, required: true }, lat: { type: Number, required: true }, lng: { type: Number, required: true } },
  { _id: false },
);

const userSchema = new Schema<UserDoc>(
  {
    _id: String,
    name: { type: String, required: true },
    email: { type: String, lowercase: true, trim: true },
    passwordHash: { type: String, select: false },
    profile: {
      diet: { type: String, enum: DIETS, required: true },
      allergens: { type: [{ type: String, enum: ALLERGENS }], default: [] },
      address: { type: addressSchema, required: true },
      defaultBudget: { type: Number, default: null },
    },
    expiresAt: Date,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
userSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: "string" } } });
userSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const User = model<UserDoc>("User", userSchema);

/** Browser sessions and MCP tokens. Only the hash is stored, so a database leak leaks no tokens. */
export interface TokenDoc {
  _id: string;
  userId: string;
  kind: "web" | "mcp";
  label: string;
  expiresAt: Date;
  createdAt: Date;
}

const tokenSchema = new Schema<TokenDoc>(
  {
    _id: String,
    userId: { type: String, required: true, index: true },
    kind: { type: String, enum: ["web", "mcp"], required: true },
    label: { type: String, default: "" },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
tokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Token = model<TokenDoc>("Token", tokenSchema);
