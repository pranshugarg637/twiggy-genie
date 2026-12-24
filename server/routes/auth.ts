import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { config } from "../config.js";
import { AppError } from "../lib/errors.js";
import { ALLERGENS, DIETS } from "../domain/diet.js";
import { CITIES } from "../domain/places.js";
import { Token, User, type UserDoc } from "../models/user.js";
import { buildProfile, createEvalUser, issueToken, logIn, publicUser, revokeToken, signUp, userFromToken } from "../services/accounts.js";

declare module "express-serve-static-core" {
  interface Request {
    user?: UserDoc;
    tokenKind?: "web" | "mcp";
  }
}

const COOKIE = "twiggy_session";
const bearer = (req: Request) => req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];

/** Finds the user from the session cookie or a bearer token. Every private route goes through this. */
export async function requireUser(req: Request, _res: Response, next: NextFunction) {
  const token = bearer(req) ?? req.cookies?.[COOKIE];
  const found = token ? await userFromToken(token) : null;
  if (!found) throw new AppError("NOT_LOGGED_IN", "Please log in.", 401);
  req.user = found.user;
  req.tokenKind = found.kind;
  next();
}

/** Allergies and tokens can only be changed by the person in the browser, never by an assistant's token. */
export function requireBrowser(req: Request, _res: Response, next: NextFunction) {
  if (req.tokenKind !== "web") throw new AppError("BROWSER_ONLY", "This can only be changed from the Twiggy website.", 403);
  next();
}

async function startSession(res: Response, user: UserDoc) {
  const { token, expiresAt } = await issueToken(user._id, "web", "Browser");
  res.cookie(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: config.isProduction, expires: expiresAt, path: "/" });
}

const profileFields = {
  diet: z.string().max(30).optional(),
  allergens: z.array(z.string().max(40)).max(20).optional(),
  city: z.string().max(40).optional(),
  area: z.string().max(60).optional(),
  address_line: z.string().max(200).optional(),
  budget: z.number().positive().max(100_000).nullable().optional(),
};
const signUpBody = z.object({
  name: z.string().trim().min(1).max(60),
  email: z.email().max(200),
  password: z.string().min(8, "Use at least 8 characters").max(200),
  ...profileFields,
});
const logInBody = z.object({ email: z.string().max(200), password: z.string().max(200) });
const profileBody = z.object(profileFields);

export const authRoutes = Router();

authRoutes.get("/options", (_req, res) => {
  res.json({ diets: DIETS, allergens: ALLERGENS, cities: Object.fromEntries(Object.entries(CITIES).map(([city, { areas }]) => [city, Object.keys(areas)])) });
});

authRoutes.post("/auth/signup", async (req, res) => {
  const user = await signUp(signUpBody.parse(req.body));
  await startSession(res, user);
  res.status(201).json(publicUser(user));
});

authRoutes.post("/auth/login", async (req, res) => {
  const { email, password } = logInBody.parse(req.body);
  const user = await logIn(email, password);
  await startSession(res, user);
  res.json(publicUser(user));
});

authRoutes.post("/auth/logout", async (req, res) => {
  const token = req.cookies?.[COOKIE];
  if (token) await revokeToken(token);
  res.clearCookie(COOKIE, { path: "/" }).status(204).end();
});

authRoutes.get("/me", requireUser, (req, res) => void res.json(publicUser(req.user!)));

authRoutes.patch("/me/profile", requireUser, requireBrowser, async (req, res) => {
  const profile = buildProfile(profileBody.parse(req.body), req.user!.profile);
  const user = await User.findByIdAndUpdate(req.user!._id, { $set: { profile } }, { returnDocument: "after", lean: true });
  res.json(publicUser(user as UserDoc));
});

// ── MCP tokens for Claude Desktop, Cursor and so on ──

authRoutes.get("/tokens", requireUser, requireBrowser, async (req, res) => {
  const tokens = await Token.find({ userId: req.user!._id, kind: "mcp" }).sort({ createdAt: -1 }).lean();
  res.json(tokens.map((t) => ({ id: t._id.slice(0, 16), label: t.label, created_at: t.createdAt, expires_at: t.expiresAt })));
});

authRoutes.post("/tokens", requireUser, requireBrowser, async (req, res) => {
  const { label } = z.object({ label: z.string().trim().min(1).max(40).default("My assistant") }).parse(req.body ?? {});
  const { token, expiresAt } = await issueToken(req.user!._id, "mcp", label);
  res.status(201).json({ token, expires_at: expiresAt });
});

authRoutes.delete("/tokens/:id", requireUser, requireBrowser, async (req, res) => {
  const id = z.string().regex(/^[0-9a-f]{16}$/).parse(req.params.id);
  await Token.deleteOne({ _id: { $regex: `^${id}` }, userId: req.user!._id, kind: "mcp" });
  res.status(204).end();
});

// ── Contract for the automated tests ──

authRoutes.post("/eval/token", async (req, res) => {
  const { token, user } = await createEvalUser(profileBody.parse(req.body ?? {}));
  const origin = config.publicUrl || `${req.protocol}://${req.get("host")}`;
  res.json({ token, mcp_url: `${origin}/mcp`, user_id: user._id, profile: publicUser(user).profile });
});
