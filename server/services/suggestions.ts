import type { UserDoc } from "../models/user.js";
import { searchRestaurants } from "./catalog.js";
import { usualDishes } from "./orders.js";

/** Mealtime in India, whatever time zone the server runs in. */
export function mealTime(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Kolkata" }).format(now));
  if (hour >= 5 && hour < 11) return { name: "breakfast", query: "breakfast" };
  if (hour >= 11 && hour < 16) return { name: "lunch", query: "meal" };
  if (hour >= 16 && hour < 19) return { name: "evening snacks", query: "snack" };
  if (hour >= 19 && hour < 23) return { name: "dinner", query: "meal" };
  return { name: "a late-night bite", query: "dessert" };
}

/** Starter ideas for right now. They come from the same search, so they are always safe to order. */
export async function suggestFor(user: UserDoc, now = new Date()) {
  const meal = mealTime(now);
  const [found, usual] = await Promise.all([
    searchRestaurants(user.profile, { query: meal.query, max_price: user.profile.defaultBudget ?? undefined, limit: 10 }),
    usualDishes(user, 1),
  ]);
  const seen = new Set<string>();
  const dishes = found.restaurants
    .flatMap((r) => r.matching_dishes.map((d) => ({ dish_id: d.dish_id, name: d.name, price: d.price, eta_minutes: d.eta_minutes, restaurant: r.name })))
    .filter((d) => {
      const base = d.name.replace(/\s*\(.*\)$/, "");
      return seen.has(base) ? false : Boolean(seen.add(base));
    })
    .slice(0, 3);
  return { meal: meal.name, dishes, usual: usual[0] ?? null };
}
