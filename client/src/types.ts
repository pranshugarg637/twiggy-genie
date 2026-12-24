export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";

export interface Profile {
  diet: Diet;
  allergens: string[];
  city: string;
  area: string;
  address_line: string;
  budget: number | null;
}
export interface User {
  id: string;
  name: string;
  email: string | null;
  profile: Profile;
}
export interface Options {
  diets: Diet[];
  allergens: string[];
  cities: Record<string, string[]>;
}
export interface CartItem {
  dish_id: string;
  name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  veg_type: string;
  spice_level: number;
  allergens: string[];
}
export interface Cart {
  restaurant: { restaurant_id: string; name: string } | null;
  items: CartItem[];
  item_count: number;
  total: number;
  eta_minutes: number | null;
  deliver_to: string;
  default_budget: number | null;
  over_budget: boolean;
  problems: string[];
}
export interface Preview {
  status: "ready" | "needs_extra_confirmation";
  confirmation_id: string | null;
  expires_at: string | null;
  cart: Cart;
  extra_confirmation_reasons: string[];
}
export type OrderStatus = "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
export interface Order {
  order_id: string;
  status: OrderStatus;
  message: string;
  restaurant: { name: string };
  items: { dish_id: string; name: string; quantity: number; line_total: number }[];
  total: number;
  eta_minutes: number;
  deliver_to: string;
  can_cancel: boolean;
  history: { status: OrderStatus; at: string }[];
  placed_at: string;
}
export interface Suggestions {
  meal: string;
  dishes: { dish_id: string; name: string; price: number; eta_minutes: number; restaurant: string }[];
  usual: { name: string; restaurant: string; usual_quantity: number } | null;
}
export interface ToolError {
  error: { code: string; message: string; hint?: string };
}
export const isToolError = (output: unknown): output is ToolError => typeof output === "object" && output !== null && "error" in output;
