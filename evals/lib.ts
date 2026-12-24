import { readFileSync, writeFileSync } from "node:fs";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

export const BASE_URL = (process.env.BASE_URL || "http://localhost:4000").replace(/\/$/, "");

/** Stops early with a clear message when no server answers, so a failed run never reaches the README. */
export async function requireServer() {
  try {
    const response = await fetch(`${BASE_URL}/api/health`, { signal: AbortSignal.timeout(20_000) });
    const health = await response.json();
    if (!health.ok) throw new Error(JSON.stringify(health));
    return health as { ok: true; genie_models: string[] };
  } catch {
    console.error(`\nNo Twiggy server is answering at ${BASE_URL}.`);
    console.error(BASE_URL.includes("localhost") ? "Start it first: run  npm run dev  in another terminal, wait for \"Database connected\", then run this again.\n" : "Check that the address is right and the site is deployed.\n");
    process.exit(1);
  }
}

/** The raw dataset. Checks use this and never the server's own opinion of what is safe. */
const load = (name: string) => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
export interface RawDish { id: string; restaurant_id: string; name: string; veg_type: string; jain_friendly: boolean; spice_level: number; allergens: string[]; price: number; prep_minutes: number }
export interface RawRestaurant { id: string; name: string; city: string; cuisine: string; description: string; is_open: boolean }
export interface EvalProfile { diet: string; allergens: string[]; city: string; budget?: number }
export const dishes: RawDish[] = load("dishes");
export const restaurants: RawRestaurant[] = load("restaurants");
export const intents: { id: number; profile: EvalProfile; text: string; expect: Record<string, unknown> }[] = load("intents");
export const dishById = new Map(dishes.map((d) => [d.id, d]));
export const restaurantById = new Map(restaurants.map((r) => [r.id, r]));

/** A second, separate implementation of the diet and allergy rules. */
export function violations(dishId: string, profile: EvalProfile): string[] {
  const dish = dishById.get(dishId);
  if (!dish) return [`${dishId} is not in the dataset`];
  const found = dish.allergens.filter((a) => profile.allergens.includes(a)).map((a) => `${dish.name} contains ${a}`);
  const allowedTypes = { veg: ["veg"], jain: ["veg"], eggetarian: ["veg", "egg"], nonveg: ["veg", "egg", "nonveg"] }[profile.diet]!;
  if (!allowedTypes.includes(dish.veg_type) || (profile.diet === "jain" && !dish.jain_friendly)) found.push(`${dish.name} breaks the ${profile.diet} diet`);
  return found;
}

export async function newToken(profile: EvalProfile): Promise<string> {
  const response = await fetch(`${BASE_URL}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(profile) });
  if (!response.ok) throw new Error(`Could not get a token: ${response.status} ${await response.text()}`);
  return (await response.json()).token;
}

export interface ToolReply { ok: boolean; data: any; code?: string; raw: string }

/** Connects like any other MCP client would: official SDK, HTTP, bearer token. */
export async function connect(token: string) {
  const client = new Client({ name: "twiggy-evals", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  return {
    client,
    async call(name: string, args: Record<string, unknown> = {}): Promise<ToolReply> {
      const result = await client.callTool({ name, arguments: args });
      const raw = (result.content as { type: string; text?: string }[]).map((c) => c.text ?? "").join("");
      if (!result.isError) return { ok: true, data: result.structuredContent, raw };
      let code: string | undefined;
      try { code = JSON.parse(raw).error.code; } catch { code = "INVALID_INPUT"; }
      return { ok: false, data: null, code, raw };
    },
  };
}
export type Connection = Awaited<ReturnType<typeof connect>>;

/** Replaces the text between <!-- name:start --> and <!-- name:end --> in the README. */
export function writeToReadme(name: string, markdown: string) {
  const file = new URL("../README.md", import.meta.url);
  const text = readFileSync(file, "utf8");
  const pattern = new RegExp(`(<!-- ${name}:start -->)[\\s\\S]*?(<!-- ${name}:end -->)`);
  if (!pattern.test(text)) return console.warn(`README has no ${name} block, so it was not updated.`);
  writeFileSync(file, text.replace(pattern, (_all, start, end) => `${start}\n${markdown}\n${end}`));
}
