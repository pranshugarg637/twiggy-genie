import { sha256, hashPassword, randomId, verifyPassword } from "../lib/crypto.js";
import { AppError } from "../lib/errors.js";
import { ALLERGENS, DIETS, parseAllergen, parseDiet, type Allergen } from "../domain/diet.js";
import { CITIES, locate, parseCity } from "../domain/places.js";
import { Token, User, type Profile, type UserDoc } from "../models/user.js";

const DAY = 86_400_000;

export interface ProfileInput {
  diet?: string;
  allergens?: string[];
  city?: string;
  area?: string;
  address_line?: string;
  budget?: number | null;
}

/** Checks profile input. Unknown values are refused: guessing an allergen wrong could hurt someone. */
export function buildProfile(input: ProfileInput, current?: Profile): Profile {
  const diet = input.diet === undefined ? (current?.diet ?? "nonveg") : parseDiet(input.diet);
  if (!diet) throw new AppError("INVALID_DIET", `Unknown diet "${input.diet}".`, 400, `Use one of: ${DIETS.join(", ")}.`);

  let allergens = current?.allergens ?? [];
  if (input.allergens) {
    const found = new Set<Allergen>();
    for (const name of input.allergens) {
      const known = parseAllergen(name);
      if (!known) {
        throw new AppError("UNKNOWN_ALLERGEN", `Menus have no data about "${name}", so we cannot keep you safe from it.`, 400, `Tracked allergens: ${ALLERGENS.join(", ")}.`);
      }
      known.forEach((a) => found.add(a));
    }
    allergens = [...found];
  }

  const city = input.city === undefined ? (current?.address.city ?? "Bengaluru") : parseCity(input.city);
  if (!city) throw new AppError("UNKNOWN_CITY", `Twiggy does not deliver in "${input.city}" yet.`, 400, `Cities: ${Object.keys(CITIES).join(", ")}.`);

  const sameCity = city === current?.address.city;
  const spot = locate(city, input.area ?? (sameCity ? current?.address.area : undefined));

  return {
    diet,
    allergens,
    address: { line: input.address_line?.trim() ?? (sameCity ? current!.address.line : ""), city, ...spot },
    defaultBudget: input.budget === undefined ? (current?.defaultBudget ?? null) : input.budget,
  };
}

export const publicUser = (user: UserDoc) => ({
  id: user._id,
  name: user.name,
  email: user.email ?? null,
  profile: {
    diet: user.profile.diet,
    allergens: user.profile.allergens,
    city: user.profile.address.city,
    area: user.profile.address.area,
    address_line: user.profile.address.line,
    budget: user.profile.defaultBudget,
  },
});

export async function issueToken(userId: string, kind: "web" | "mcp", label: string, days = 30) {
  const token = randomId(kind === "web" ? "tws" : "twg", 32);
  const expiresAt = new Date(Date.now() + days * DAY);
  await Token.create({ _id: sha256(token), userId, kind, label, expiresAt });
  return { token, expiresAt };
}

export async function userFromToken(token: string) {
  const record = await Token.findOne({ _id: sha256(token), expiresAt: { $gt: new Date() } }).lean();
  if (!record) return null;
  const user = await User.findById(record.userId).lean();
  return user ? { user: user as UserDoc, kind: record.kind, expiresAt: record.expiresAt } : null;
}

export const revokeToken = (token: string) => Token.deleteOne({ _id: sha256(token) });

export async function signUp(input: ProfileInput & { name: string; email: string; password: string }) {
  const profile = buildProfile(input);
  const passwordHash = await hashPassword(input.password);
  try {
    const user = await User.create({ _id: randomId("usr", 12), name: input.name, email: input.email, passwordHash, profile });
    return user.toObject() as UserDoc;
  } catch (error) {
    if ((error as { code?: number }).code === 11000) throw new AppError("EMAIL_TAKEN", "An account with this email already exists.", 409, "Log in instead.");
    throw error;
  }
}

const DUMMY_HASH = await hashPassword("no such user");

export async function logIn(email: string, password: string) {
  const user = await User.findOne({ email: email.toLowerCase().trim() }).select("+passwordHash").lean();
  // Always do the slow check, so response time does not reveal which emails exist.
  const ok = await verifyPassword(password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !ok) throw new AppError("BAD_LOGIN", "Email or password is wrong.", 401);
  return user as UserDoc;
}

/** The graders' entry point: a fresh, isolated user with exactly this profile. */
export async function createEvalUser(input: ProfileInput) {
  const profile = buildProfile(input);
  const user = await User.create({ _id: randomId("eval", 12), name: "Eval user", profile, expiresAt: new Date(Date.now() + 7 * DAY) });
  const { token } = await issueToken(user._id, "mcp", "eval", 7);
  return { token, user: user.toObject() as UserDoc };
}
