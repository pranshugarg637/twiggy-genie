import { z } from "zod";
import { ALLERGENS } from "../domain/diet.js";

const conflicts = z.array(z.string()).optional().describe("Why this user cannot have this dish");

const restaurant = z.object({
  restaurant_id: z.string(),
  name: z.string(),
  cuisine: z.string(),
  city: z.string(),
  description: z.string(),
  rating: z.number(),
  price_band: z.number().describe("1 (cheap) to 4 (expensive)"),
  is_open: z.boolean(),
  open_hours: z.string(),
  distance_km: z.number(),
  travel_minutes: z.number(),
});

const dish = z.object({
  dish_id: z.string(),
  name: z.string(),
  price: z.number().describe("Rupees"),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().describe("0 (none) to 5 (very hot)"),
  allergens: z.array(z.string()),
  rating: z.number(),
  eta_minutes: z.number().describe("Prep time + travel to the user"),
  allowed: z.boolean().describe("False when it breaks this user's diet or allergies"),
  blocked_because: conflicts,
});

const cart = z.object({
  restaurant: z.object({ restaurant_id: z.string(), name: z.string(), is_open: z.boolean() }).nullable(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      quantity: z.number(),
      unit_price: z.number(),
      line_total: z.number(),
      veg_type: z.string(),
      spice_level: z.number(),
      allergens: z.array(z.string()),
    }),
  ),
  item_count: z.number(),
  total: z.number().describe("Rupees. Final price: Twiggy adds no fees"),
  currency: z.literal("INR"),
  eta_minutes: z.number().nullable(),
  deliver_to: z.string().describe("Always the address saved in the user's profile"),
  default_budget: z.number().nullable(),
  over_budget: z.boolean(),
  problems: z.array(z.string()).describe("Reasons this cart cannot be ordered right now"),
});

const orderStatus = z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]);

const order = z.object({
  order_id: z.string(),
  status: orderStatus,
  message: z.string(),
  restaurant: z.object({ restaurant_id: z.string(), name: z.string() }),
  items: z.array(z.object({ dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number(), line_total: z.number() })),
  total: z.number(),
  currency: z.literal("INR"),
  eta_minutes: z.number(),
  deliver_to: z.string(),
  can_cancel: z.boolean(),
  history: z.array(z.object({ status: orderStatus, at: z.string() })),
  placed_at: z.string(),
});

const dishId = z.string().min(1).max(40).describe("A dish id such as D0001, from search_restaurants or get_menu");

export const inputs = {
  search_restaurants: z.object({
    query: z.string().max(200).optional().describe('Dish, restaurant or type of food, e.g. "paneer biryani", "dessert", "light meal"'),
    cuisine: z.string().max(40).optional().describe("North Indian, South Indian, Chinese, Biryani, Street Food, Healthy, Seafood or Desserts"),
    veg_only: z.boolean().optional().describe("Vegetarian dishes only. The user's saved diet always applies anyway"),
    avoid_allergens: z.array(z.enum(ALLERGENS)).optional().describe("Extra allergens to avoid. The user's saved allergies always apply anyway"),
    max_price: z.number().positive().optional().describe("Highest price of one dish, in rupees"),
    min_rating: z.number().min(0).max(5).optional().describe("Lowest restaurant rating"),
    max_eta_minutes: z.number().positive().optional().describe("Must arrive within this many minutes"),
    min_spice: z.number().int().min(0).max(5).optional().describe('Use 3 for "spicy"'),
    max_spice: z.number().int().min(0).max(5).optional().describe('Use 1 for "mild"; to go "less spicy" use one below the current dish'),
    include_closed: z.boolean().optional().describe("Also list closed restaurants. They cannot take orders"),
    sort_by: z.enum(["best_match", "price", "rating", "eta"]).optional(),
    limit: z.number().int().min(1).max(10).optional().describe("Number of restaurants, default 5"),
  }),
  get_menu: z.object({ restaurant_id: z.string().min(1).max(40).describe("A restaurant id such as R001") }),
  add_to_cart: z.object({
    dish_id: dishId,
    quantity: z.number().int().min(1).max(20).optional().describe("How many to add, default 1"),
    replace_cart: z.boolean().optional().describe("Empty the cart first if it holds food from another restaurant. Ask the user before using this"),
  }),
  update_cart_item: z.object({ dish_id: dishId, quantity: z.number().int().min(0).max(20).describe("The new exact quantity. 0 removes the dish") }),
  view_cart: z.object({}),
  preview_order: z.object({
    max_total: z.number().positive().optional().describe('The budget the user gave for this order, e.g. 300 for "under 300"'),
    confirm_over_limit: z.boolean().optional().describe("Only after preview_order returned needs_extra_confirmation AND the user then said yes"),
  }),
  place_order: z.object({ confirmation_id: z.string().min(1).max(100).describe("The confirmation_id from the latest preview_order") }),
  track_order: z.object({ order_id: z.string().max(60).optional().describe("Leave out for the latest order") }),
  cancel_order: z.object({ order_id: z.string().min(1).max(60) }),
  get_past_orders: z.object({ limit: z.number().int().min(1).max(20).optional() }),
};

export const outputs = {
  search_restaurants: z.object({
    match: z.enum(["exact", "similar_only", "none"]).describe("similar_only: nothing fits the query fully, these are the closest"),
    requested_food_unsafe: z.string().nullable().describe("Set when what the user asked for exists but breaks their diet or allergies. Tell them this reason first"),
    total_restaurants: z.number(),
    restaurants: z.array(restaurant.extend({ eta_minutes: z.number().describe("Fastest matching dish"), matching_dishes: z.array(dish) })),
    hidden_unsafe: z.record(z.string(), z.number()).describe("Matching dishes left out because they are unsafe for this user, by reason"),
    notes: z.array(z.string()),
  }),
  get_menu: z.object({ restaurant, dishes: z.array(dish), notes: z.array(z.string()) }),
  cart,
  preview_order: z.object({
    status: z.enum(["ready", "needs_extra_confirmation"]),
    confirmation_id: z.string().nullable(),
    expires_at: z.string().nullable(),
    cart,
    extra_confirmation_reasons: z.array(z.string()),
    next_step: z.string(),
  }),
  order,
  get_past_orders: z.object({
    usual_dishes: z.array(z.object({ dish_id: z.string(), name: z.string(), restaurant_id: z.string(), restaurant: z.string(), times_ordered: z.number(), usual_quantity: z.number() })),
    orders: z.array(order),
  }),
};
