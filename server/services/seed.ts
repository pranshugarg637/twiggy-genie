import { readFile } from "node:fs/promises";
import path from "node:path";
import { config } from "../config.js";
import { Dish, Restaurant } from "../models/catalog.js";

const readData = async (file: string) => JSON.parse(await readFile(path.join(config.rootDir, "data", file), "utf8"));

/** Loads the dataset with its own ids (R001, D0001). Safe to run again. */
export async function seedCatalog() {
  const [restaurants, dishes] = await Promise.all([readData("restaurants.json"), readData("dishes.json")]);

  await Restaurant.bulkWrite(
    restaurants.map((r: any) => ({
      replaceOne: {
        filter: { _id: r.id },
        upsert: true,
        replacement: {
          _id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, description: r.description, lat: r.lat, lng: r.lng,
          rating: r.rating, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band,
        },
      },
    })),
  );
  await Dish.bulkWrite(
    dishes.map((d: any) => ({
      replaceOne: {
        filter: { _id: d.id },
        upsert: true,
        replacement: {
          _id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly, spiceLevel: d.spice_level,
          allergens: d.allergens, price: d.price, prepMinutes: d.prep_minutes, rating: d.rating,
        },
      },
    })),
  );
  return { restaurants: restaurants.length, dishes: dishes.length };
}
