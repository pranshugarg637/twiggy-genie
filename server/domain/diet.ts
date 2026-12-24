/**
 * The safety rules. Pure functions with no database and no AI, so they can be
 * tested alone and they behave the same for Genie, Claude Desktop or curl.
 */
export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

export const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"] as const;
export type Allergen = (typeof ALLERGENS)[number];

export interface FoodProfile {
  diet: Diet;
  allergens: Allergen[];
}

export interface FoodFacts {
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  allergens: string[];
}

const DIET_NAMES: Record<string, Diet> = {
  veg: "veg", vegetarian: "veg", pureveg: "veg",
  jain: "jain",
  eggetarian: "eggetarian", eggitarian: "eggetarian", egg: "eggetarian",
  nonveg: "nonveg", nonvegetarian: "nonveg", any: "nonveg", none: "nonveg",
};

const ALLERGEN_NAMES: Record<string, Allergen[]> = {
  peanut: ["peanut"], groundnut: ["peanut"],
  treenut: ["tree_nut"], cashew: ["tree_nut"], almond: ["tree_nut"], pistachio: ["tree_nut"], walnut: ["tree_nut"],
  nut: ["peanut", "tree_nut"],
  dairy: ["dairy"], milk: ["dairy"], lactose: ["dairy"],
  gluten: ["gluten"], wheat: ["gluten"],
  soy: ["soy"], soya: ["soy"],
  egg: ["egg"],
  shellfish: ["shellfish"], prawn: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"],
};

const squash = (value: string) => value.toLowerCase().replace(/[^a-z]/g, "");

export function parseDiet(value: string): Diet | null {
  return DIET_NAMES[squash(value)] ?? null;
}

/** "Peanuts", "tree nuts", "milk" -> dataset allergen names. Null when we do not track it. */
export function parseAllergen(value: string): Allergen[] | null {
  const key = squash(value);
  return ALLERGEN_NAMES[key] ?? ALLERGEN_NAMES[key.replace(/s$/, "")] ?? null;
}

/** Everything that makes this dish wrong for this person. Empty means it is allowed. */
export function findConflicts(food: FoodFacts, profile: FoodProfile): string[] {
  const conflicts: string[] = [];

  // Missing allergen data is treated as unsafe, not as allergen-free.
  if (!Array.isArray(food.allergens)) {
    if (profile.allergens.length) conflicts.push("allergen information is missing");
  } else {
    for (const allergen of profile.allergens) {
      if (food.allergens.includes(allergen)) conflicts.push(`contains ${allergen.replace("_", " ")}`);
    }
  }

  const isVeg = food.vegType === "veg" && !food.allergens?.some((a) => a === "egg" || a === "shellfish");
  if (profile.diet === "veg" && !isVeg) conflicts.push("not vegetarian");
  if (profile.diet === "jain" && !(isVeg && food.jainFriendly)) conflicts.push("not Jain-friendly");
  if (profile.diet === "eggetarian" && food.vegType === "nonveg") conflicts.push("not eggetarian");

  return conflicts;
}

/**
 * Limits said in a message: "no peanuts", "gluten free", "I'm allergic to soy",
 * "dairy nahi", "I am Jain". They only ever get added to the saved profile.
 */
export function statedRestrictions(text: string): Partial<FoodProfile> {
  const words = text.toLowerCase().replace(/[’']/g, "").replace(/([,.!?;])/g, " $1 ").split(/[\s-]+/).filter(Boolean);
  const found = new Set<Allergen>();
  const nameAt = (i: number): [Allergen[], number] | null => {
    const two = /^[a-z]+$/.test(words[i] ?? "") && words[i + 1] ? parseAllergen(`${words[i]} ${words[i + 1]}`) : null;
    if (two) return [two, 2];
    const one = words[i] ? parseAllergen(words[i]!) : null;
    return one ? [one, 1] : null;
  };
  /** Reads a list such as "peanuts, dairy or any soy". */
  const readList = (from: number) => {
    let i = words[from] === "any" ? from + 1 : from;
    if (!nameAt(i)) return; // "no, eggs please" is not "no eggs"
    while (i < words.length) {
      const hit = nameAt(i);
      if (hit) {
        hit[0].forEach((a) => found.add(a));
        i += hit[1];
      } else if ([",", "and", "or", "any", "aur", "ya", "no"].includes(words[i]!) && i < from + 12) i++;
      else break;
    }
  };

  words.forEach((word, i) => {
    if (["no", "without", "avoid", "bina"].includes(word)) readList(i + 1);
    if (word === "allergic" && words[i + 1] === "to" && words[i - 1] !== "not") readList(i + 2);
    // "gluten free", "peanut allergy", "dairy nahi", "soy se allergy"
    const hit = nameAt(i);
    const next = hit ? words.slice(i + hit[1], i + hit[1] + 2) : [];
    if (hit && (["free", "allergy", "allergic", "nahi", "nahin", "mat"].includes(next[0] ?? "") || next.join(" ") === "se allergy")) hit[0].forEach((a) => found.add(a));
  });

  const diet = text.toLowerCase().match(/\b(?:i am|i'm|i’m|im|we are|main|mai|hum)\s+(?:a\s+|pure\s+|strictly\s+)?(vegetarian|veg|jain|eggetarian)\b/)?.[1];
  return { ...(found.size > 0 && { allergens: [...found] }), ...(diet && { diet: parseDiet(diet)! }) };
}

const STRICTNESS: Record<Diet, number> = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };

/** Combines two profiles into the stricter one. Nothing here can make a rule weaker. */
export function tighten<T extends FoodProfile>(profile: T, extra: Partial<FoodProfile>): T {
  return {
    ...profile,
    diet: extra.diet && STRICTNESS[extra.diet] > STRICTNESS[profile.diet] ? extra.diet : profile.diet,
    allergens: [...new Set([...profile.allergens, ...(extra.allergens ?? [])])],
  };
}
