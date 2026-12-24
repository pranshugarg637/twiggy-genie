import { Schema, model } from "mongoose";

export interface RestaurantDoc {
  _id: string;
  name: string;
  city: string;
  cuisine: string;
  /** Untrusted text. Never show it to a model: use safeDescription(). */
  description: string;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
}

const restaurantSchema = new Schema<RestaurantDoc>({
  _id: String,
  name: { type: String, required: true },
  city: { type: String, required: true },
  cuisine: { type: String, required: true },
  description: { type: String, default: "" },
  lat: { type: Number, required: true },
  lng: { type: Number, required: true },
  rating: { type: Number, required: true },
  openHours: String,
  isOpen: { type: Boolean, required: true },
  priceBand: Number,
});
restaurantSchema.index({ city: 1, cuisine: 1 });

export const Restaurant = model<RestaurantDoc>("Restaurant", restaurantSchema);

export interface DishDoc {
  _id: string;
  restaurantId: string;
  name: string;
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  price: number;
  prepMinutes: number;
  rating: number;
}

const dishSchema = new Schema<DishDoc>({
  _id: String,
  restaurantId: { type: String, required: true },
  name: { type: String, required: true },
  vegType: { type: String, enum: ["veg", "egg", "nonveg"], required: true },
  jainFriendly: { type: Boolean, required: true },
  spiceLevel: { type: Number, required: true },
  allergens: { type: [String], default: undefined },
  price: { type: Number, required: true },
  prepMinutes: { type: Number, required: true },
  rating: { type: Number, required: true },
});
dishSchema.index({ restaurantId: 1, price: 1 });

export const Dish = model<DishDoc>("Dish", dishSchema);
