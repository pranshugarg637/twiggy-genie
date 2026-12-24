import { statedBudget } from "./budget.js";
import { parseAllergen, statedRestrictions, type FoodProfile } from "./diet.js";

/**
 * Turns "something spicy, veg, for dinner" into filters plus the words that are
 * left to match against dish and restaurant names. Any assistant can pass the
 * user's own words and still get sensible results.
 */
export interface ParsedQuery {
  words: string[];
  /** Diet and allergens mentioned in the words themselves, e.g. "jain food, gluten free". */
  restrictions: Partial<FoodProfile>;
  minSpice?: number;
  maxSpice?: number;
  maxPrice?: number;
  maxEta?: number;
}

const SPELLINGS: Record<string, string> = {
  biriyani: "biryani", briyani: "biryani", biriani: "biryani", panner: "paneer", panir: "paneer",
  chowmein: "noodles", noodle: "noodles", chole: "chole", parantha: "paratha", vadapav: "vada pav",
  prawns: "prawn", sweets: "dessert", sweet: "dessert", desserts: "dessert", mithai: "dessert", meetha: "dessert",
  lunch: "meal", dinner: "meal", meals: "meal", thalis: "thali", nashta: "breakfast", snacks: "snack",
  chinese: "chinese", salads: "salad", eggs: "egg",
};

const FILLER = new Set(
  ("a an the some something anything food dish dishes order get me i want need would like please for from of in at with and or to my we us " +
    "two one people person good nice best tasty restaurant restaurants place under rs inr rupees less than cheap near nearby delivery deliver kuch khana chahiye mujhe " +
    "make made it that arrives arrive minutes minute mins min am im is are on no not without avoid free allergic allergy bina nahi whatever they recommend office").split(" "),
);

export function parseQuery(query = ""): ParsedQuery {
  const parsed: ParsedQuery = { words: [], restrictions: statedRestrictions(query) };
  const budget = statedBudget(query);
  const minutes = query.match(/(\d{1,3})\s*-?\s*min/i)?.[1];
  if (budget) parsed.maxPrice = budget;
  if (minutes) parsed.maxEta = Number(minutes);
  const avoided = new Set(parsed.restrictions.allergens);
  const text = query.toLowerCase().replace(/non[\s-]?veg(etarian)?/g, "").replace(/[^a-z0-9\s]/g, " ");
  const words = text.split(/\s+/).flatMap((word) => (SPELLINGS[word] ?? word).split(" "));

  for (const word of words) {
    if (!word || FILLER.has(word)) continue;
    if (["spicy", "hot", "teekha", "tikha", "masaledar"].includes(word)) parsed.minSpice = 3;
    else if (["mild", "bland"].includes(word)) parsed.maxSpice = 1;
    else if (["veg", "vegetarian"].includes(word)) parsed.restrictions = { diet: "veg", ...parsed.restrictions };
    else if (word === "jain") parsed.restrictions = { ...parsed.restrictions, diet: "jain" };
    // "gluten free food": gluten is something to avoid here, not something to look for.
    else if (parseAllergen(word)?.some((a) => avoided.has(a))) continue;
    else parsed.words.push(word);
  }
  return parsed;
}

/** Which words appear in the text. "biryanis" also matches "biryani". */
function present(words: string[], text: string): string[] {
  const haystack = ` ${text.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  return words.filter((word) => haystack.includes(` ${word} `) || haystack.includes(` ${word.replace(/s$/, "")} `));
}

/**
 * Dish words must all be about the dish. Otherwise "chicken biryani" would match
 * Butter Chicken from a place called "Biryani Hub". A restaurant can be asked for
 * by name ("Dosa Hub 12") or together with a dish ("vada from Dosa Hub 12").
 */
export function matchQuery(words: string[], dishText: string, restaurantName: string): { matched: number; full: boolean } {
  // Numbers are amounts ("10 paneer biryani") unless they belong to a restaurant's name.
  const dishWords = words.filter((word) => !/^\d+$/.test(word));
  const inDish = present(dishWords, dishText);
  if (inDish.length === dishWords.length) return { matched: words.length, full: true };

  const inName = present(words, restaurantName);
  const nameWords = restaurantName.split(/\s+/).length;
  if (inName.length >= 2 && (inName.length === words.length || inName.length === nameWords)) {
    const rest = words.filter((word) => !inName.includes(word));
    const restInDish = present(rest, dishText);
    return { matched: inName.length + restInDish.length, full: restInDish.length === rest.length };
  }
  return { matched: inDish.length, full: false };
}

/** The dataset has no categories, so each of its 46 base dishes gets a few search tags. */
const TAGS: Record<string, string> = {
  "Aloo Paratha": "breakfast meal bread", "Bhel Puri": "snack chaat light", "Butter Chicken": "meal curry",
  "Chettinad Chicken": "meal curry", "Chicken Kathi Roll": "snack roll", "Chilli Paneer": "meal starter",
  "Chocolate Brownie": "dessert", "Chole Bhature": "meal breakfast", "Crab Masala": "meal curry seafood",
  Dabeli: "snack", "Dal Makhani": "meal curry", "Egg Biryani": "meal rice", "Egg Fried Rice": "meal rice",
  "Fish Fry": "meal starter seafood", "Fruit Custard": "dessert light", "Grilled Chicken Bowl": "meal light healthy",
  "Gulab Jamun": "dessert", "Hyderabadi Chicken Biryani": "meal rice", "Idli Sambar": "breakfast light meal",
  "Jeera Rice": "meal rice light", "Kadai Paneer": "meal curry", "Kung Pao Chicken": "meal starter",
  "Lemon Rice": "meal rice light", "Masala Dosa": "breakfast meal", "Medu Vada": "breakfast snack",
  "Millet Khichdi": "meal light healthy", "Mutton Biryani": "meal rice", "Mysore Masala Dosa": "breakfast meal",
  "Paneer Biryani": "meal rice", "Paneer Butter Masala": "meal curry", "Paneer Tikka Salad": "light healthy salad",
  "Pani Puri": "snack chaat", "Pav Bhaji": "snack meal", "Peanut Chikki": "dessert", "Prawn Curry": "meal curry seafood",
  "Quinoa Salad": "light healthy salad", Rasmalai: "dessert", "Rava Upma": "breakfast light", "Rogan Josh": "meal curry",
  "Schezwan Fried Rice": "meal rice", "Sprouts Chaat": "snack light healthy chaat", "Vada Pav": "snack",
  "Veg Dum Biryani": "meal rice", "Veg Hakka Noodles": "meal noodles", "Veg Manchurian": "meal starter",
  "Veg Thali": "meal",
};

export const baseName = (dishName: string) => dishName.replace(/\s*\(.*\)$/, "");
export const tagsFor = (dishName: string) => (TAGS[baseName(dishName)] ?? "").split(" ").filter(Boolean);
