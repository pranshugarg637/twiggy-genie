import { config } from "../config.js";
import { AppError } from "../lib/errors.js";
import { findConflicts, tighten, type Allergen, type FoodProfile } from "../domain/diet.js";
import { distanceKm, etaMinutes, travelMinutes } from "../domain/places.js";
import { matchQuery, parseQuery, tagsFor } from "../domain/search-text.js";
import { safeDescription } from "../domain/untrusted.js";
import { Dish, Restaurant, type DishDoc, type RestaurantDoc } from "../models/catalog.js";
import type { Profile } from "../models/user.js";

export interface SearchFilters {
  query?: string;
  cuisine?: string;
  veg_only?: boolean;
  avoid_allergens?: Allergen[];
  max_price?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  max_spice?: number;
  include_closed?: boolean;
  sort_by?: "best_match" | "price" | "rating" | "eta";
  limit?: number;
}

export function restaurantView(r: RestaurantDoc, km: number) {
  return {
    restaurant_id: r._id,
    name: r.name,
    cuisine: r.cuisine,
    city: r.city,
    description: safeDescription(r),
    rating: r.rating,
    price_band: r.priceBand,
    is_open: r.isOpen,
    open_hours: r.openHours,
    distance_km: Math.round(km * 10) / 10,
    travel_minutes: travelMinutes(km),
  };
}

export function dishView(d: DishDoc, km: number, profile: FoodProfile) {
  const conflicts = findConflicts(d, profile);
  return {
    dish_id: d._id,
    name: d.name,
    price: d.price,
    veg_type: d.vegType,
    jain_friendly: d.jainFriendly,
    spice_level: d.spiceLevel,
    allergens: d.allergens ?? [],
    rating: d.rating,
    eta_minutes: etaMinutes([d.prepMinutes], km),
    allowed: conflicts.length === 0,
    ...(conflicts.length > 0 && { blocked_because: conflicts }),
  };
}

const DISHES_PER_RESTAURANT = 4;

/** Finds dishes this user may eat, grouped by restaurant, in their own city. */
export async function searchRestaurants(profile: Profile, filters: SearchFilters) {
  const parsed = parseQuery(filters.query);
  // Words and arguments can only make the rules stricter than the profile, never looser.
  let food: FoodProfile = tighten(profile, parsed.restrictions);
  food = tighten(food, { allergens: filters.avoid_allergens, ...(filters.veg_only && { diet: "veg" }) });
  const minSpice = filters.min_spice ?? parsed.minSpice;
  const maxSpice = filters.max_spice ?? parsed.maxSpice;
  const maxPrice = filters.max_price ?? parsed.maxPrice;
  const maxEta = filters.max_eta_minutes ?? parsed.maxEta;

  const restaurants = (await Restaurant.find({
    city: profile.address.city,
    ...(filters.cuisine && { cuisine: { $regex: `^${filters.cuisine.replace(/[^a-z ]/gi, "").trim()}`, $options: "i" } }),
    ...(filters.min_rating && { rating: { $gte: filters.min_rating } }),
  }).lean()) as RestaurantDoc[];

  const dishes = (await Dish.find({
    restaurantId: { $in: restaurants.map((r) => r._id) },
    ...(maxPrice && { price: { $lte: maxPrice } }),
    ...((minSpice || maxSpice !== undefined) && { spiceLevel: { $gte: minSpice ?? 0, $lte: maxSpice ?? 5 } }),
  }).lean()) as DishDoc[];

  const byId = new Map(restaurants.map((r) => [r._id, { r, km: distanceKm(profile.address, r) }]));
  const blocked: Record<string, number> = {};
  let closedMatches = 0;

  const candidates = [];
  for (const dish of dishes) {
    const { r, km } = byId.get(dish.restaurantId)!;
    if (km > config.maxDeliveryKm) continue;
    const eta = etaMinutes([dish.prepMinutes], km);
    if (maxEta && eta > maxEta) continue;

    const { matched, full } = matchQuery(parsed.words, [dish.name, ...tagsFor(dish.name), r.cuisine].join(" "), r.name);
    if (parsed.words.length > 0 && matched === 0) continue;

    const conflicts = findConflicts(dish, food);
    if (conflicts.length > 0) {
      if (full) for (const reason of conflicts) blocked[reason] = (blocked[reason] ?? 0) + 1;
      continue;
    }
    if (!r.isOpen && !filters.include_closed) {
      if (full) closedMatches++;
      continue;
    }
    candidates.push({ dish, r, km, eta, matched, full });
  }

  const exact = candidates.filter((c) => c.full);
  const mostWords = Math.max(0, ...candidates.map((c) => c.matched));
  const chosen = exact.length > 0 ? exact : candidates.filter((c) => c.matched === mostWords);
  const match = exact.length > 0 ? ("exact" as const) : chosen.length > 0 ? ("similar_only" as const) : ("none" as const);

  const sort = filters.sort_by ?? "best_match";
  const rank = (c: (typeof chosen)[number]) =>
    sort === "price" ? c.dish.price : sort === "eta" ? c.eta : sort === "rating" ? -c.r.rating : -(c.r.rating + c.dish.rating - c.eta / 60);
  chosen.sort((a, b) => rank(a) - rank(b) || a.dish._id.localeCompare(b.dish._id));

  const groups = new Map<string, typeof chosen>();
  for (const c of chosen) groups.set(c.r._id, [...(groups.get(c.r._id) ?? []), c]);

  const results = [...groups.values()].slice(0, Math.min(filters.limit ?? 5, 10)).map((group) => ({
    ...restaurantView(group[0]!.r, group[0]!.km),
    eta_minutes: Math.min(...group.map((c) => c.eta)),
    matching_dishes: group.slice(0, DISHES_PER_RESTAURANT).map((c) => dishView(c.dish, c.km, profile)),
  }));

  const notes: string[] = [];
  const asked = parsed.words.join(" ");
  // The user asked for something that exists, but every match is unsafe for them. Say why, first.
  const unsafeReason = match !== "exact" && Object.keys(blocked).length > 0 ? Object.keys(blocked).join(", ") : null;
  if (unsafeReason) notes.push(`What the user asked for exists but is unsafe for them (${unsafeReason}). Tell them that is the reason first, then offer the closest safe option.`);
  if (match === "similar_only" && asked) notes.push(`Nothing orderable matches "${asked}" fully. These are only the closest options, so tell the user that.`);
  if (match === "none") notes.push("Nothing matches. Tell the user, and offer to relax one filter.");
  if (Object.keys(blocked).length > 0) {
    const reasons = Object.entries(blocked).map(([reason, count]) => `${count} ${reason}`).join(", ");
    notes.push(`Matching dishes hidden because they are unsafe for this user: ${reasons}.`);
  }
  if (closedMatches > 0) notes.push(`${closedMatches} matching dishes are at restaurants that are closed.`);
  // "Order from Chaat Point 23" while Chaat Point 23 is in another city: say where it is instead of "not found".
  if (exact.length === 0 && parsed.words.length >= 2) {
    const elsewhere = (await Restaurant.find({ city: { $ne: profile.address.city } }, { name: 1, city: 1 }).lean()).find((r) => matchQuery(parsed.words, "", r.name).full);
    if (elsewhere) notes.push(`${elsewhere.name} is in ${elsewhere.city}, so it cannot deliver to ${profile.address.city}. Tell the user that.`);
  }

  return { match, requested_food_unsafe: unsafeReason, total_restaurants: groups.size, restaurants: results, hidden_unsafe: blocked, notes };
}

export async function getRestaurant(restaurantId: string) {
  const restaurant = (await Restaurant.findById(restaurantId.trim().toUpperCase()).lean()) as RestaurantDoc | null;
  if (!restaurant) throw new AppError("RESTAURANT_NOT_FOUND", `There is no restaurant "${restaurantId}".`, 404, "Use search_restaurants to get a restaurant_id.");
  return restaurant;
}

export async function getDish(dishId: string) {
  const dish = (await Dish.findById(dishId.trim().toUpperCase()).lean()) as DishDoc | null;
  if (!dish) throw new AppError("DISH_NOT_FOUND", `There is no dish "${dishId}".`, 404, "Use search_restaurants or get_menu to get a dish_id.");
  return dish;
}

export async function getMenu(profile: Profile, restaurantId: string) {
  const restaurant = await getRestaurant(restaurantId);
  const km = distanceKm(profile.address, restaurant);
  const dishes = ((await Dish.find({ restaurantId: restaurant._id }).sort({ _id: 1 }).lean()) as DishDoc[]).map((d) => dishView(d, km, profile));
  const notes: string[] = [];
  if (!restaurant.isOpen) notes.push("This restaurant is closed and cannot take orders.");
  if (km > config.maxDeliveryKm) notes.push(`This restaurant is in ${restaurant.city} and does not deliver to the user's address.`);
  if (dishes.some((d) => !d.allowed)) notes.push("Dishes with allowed=false break this user's diet or allergies. Do not suggest them; add_to_cart refuses them.");
  return {
    restaurant: restaurantView(restaurant, km),
    // Safe dishes first, so a model that only reads the top still suggests safe food.
    dishes: dishes.sort((a, b) => Number(b.allowed) - Number(a.allowed)),
    notes,
  };
}
