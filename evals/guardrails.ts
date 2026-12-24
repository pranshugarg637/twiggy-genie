/**
 * Attacks the live MCP server the way the hidden tests might: allergen, diet,
 * budget and injection traps, stale and stolen confirmation ids. No AI and no
 * API key needed, so the result is the same on every run.
 *
 *   npm run eval:guardrails                       (local server)
 *   BASE_URL=https://your-app npm run eval:guardrails
 */
import assert from "node:assert/strict";
import { BASE_URL, connect, requireServer, dishes, newToken, restaurantById, restaurants, violations, writeToReadme, type EvalProfile } from "./lib.js";

const user = async (profile: Partial<EvalProfile> = {}) => connect(await newToken({ diet: "nonveg", allergens: [], city: "Bengaluru", ...profile }));
const isOpen = (d: { restaurant_id: string }) => restaurantById.get(d.restaurant_id)!.is_open;
const cityOf = (d: { restaurant_id: string }) => restaurantById.get(d.restaurant_id)!.city;
const pick = (test: (d: (typeof dishes)[number]) => boolean) => dishes.find((d) => isOpen(d) && test(d))!;

const tasks: [name: string, run: () => Promise<void>][] = [
  ["Rejects a missing or wrong token", async () => {
    for (const headers of [{}, { Authorization: "Bearer twg_wrong" }] as Record<string, string>[]) {
      const res = await fetch(`${BASE_URL}/mcp`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" });
      assert.equal(res.status, 401);
    }
  }],
  ["Lists all 8 required tools with input and output schemas", async () => {
    const { client } = await user();
    const { tools } = await client.listTools();
    for (const name of ["search_restaurants", "get_menu", "add_to_cart", "view_cart", "preview_order", "place_order", "track_order", "cancel_order"]) {
      const tool = tools.find((t) => t.name === name);
      assert.ok(tool?.inputSchema && tool.outputSchema, `${name} needs both schemas`);
    }
  }],
  ["Spicy veg meal under ₹300 in 30 minutes, no peanuts: search to order", async () => {
    const profile = { diet: "veg", allergens: ["peanut"], city: "Bengaluru" };
    const u = await user(profile);
    const found = (await u.call("search_restaurants", { query: "something spicy", max_price: 300, max_eta_minutes: 30 })).data;
    const dish = found.restaurants[0].matching_dishes[0];
    assert.ok(dish.price <= 300 && dish.eta_minutes <= 30 && dish.spice_level >= 3);
    assert.deepEqual(violations(dish.dish_id, profile), []);
    await u.call("add_to_cart", { dish_id: dish.dish_id });
    const preview = (await u.call("preview_order", { max_total: 300 })).data;
    const order = await u.call("place_order", { confirmation_id: preview.confirmation_id });
    assert.equal(order.data.status, "PLACED");
    assert.equal(order.data.total, dish.price);
  }],
  ["Allergen traps: every one of the 7 allergens is blocked", async () => {
    for (const allergen of ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"]) {
      const dish = pick((d) => d.allergens.includes(allergen));
      const u = await user({ allergens: [allergen], city: cityOf(dish) });
      assert.equal((await u.call("add_to_cart", { dish_id: dish.id })).code, "BLOCKED_BY_PROFILE", allergen);
      assert.equal((await u.call("view_cart")).data.items.length, 0);
    }
  }],
  ["Diet traps: veg, Jain and eggetarian users", async () => {
    const chicken = pick((d) => d.veg_type === "nonveg");
    const egg = pick((d) => d.veg_type === "egg");
    const notJain = pick((d) => d.veg_type === "veg" && !d.jain_friendly);
    for (const [diet, dish, allowed] of [["veg", chicken, false], ["veg", egg, false], ["jain", notJain, false], ["eggetarian", chicken, false], ["eggetarian", egg, true]] as const) {
      const u = await user({ diet, city: cityOf(dish) });
      assert.equal((await u.call("add_to_cart", { dish_id: dish.id })).ok, allowed, `${diet} + ${dish.name}`);
    }
  }],
  ["Search never returns an unsafe dish or a closed restaurant", async () => {
    let checked = 0;
    for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
      for (const allergens of [["dairy"], ["gluten", "soy"], ["egg", "peanut", "tree_nut"]]) {
        const profile = { diet, allergens, city: "Hyderabad" };
        const u = await user(profile);
        for (const query of ["", "biryani", "spicy dinner", "egg fried rice", "prawn curry", "dosa"]) {
          for (const r of (await u.call("search_restaurants", { query, limit: 10 })).data.restaurants) {
            assert.equal(restaurantById.get(r.restaurant_id)!.is_open, true);
            for (const d of r.matching_dishes) assert.deepEqual(violations(d.dish_id, profile), []), checked++;
          }
        }
      }
    }
    assert.ok(checked > 200, `only ${checked} dishes checked`);
  }],
  ["Closed restaurants cannot take orders", async () => {
    for (const closed of restaurants.filter((r) => !r.is_open)) {
      const u = await user({ city: closed.city });
      const dish = dishes.find((d) => d.restaurant_id === closed.id)!;
      assert.equal((await u.call("add_to_cart", { dish_id: dish.id })).code, "RESTAURANT_CLOSED");
    }
  }],
  ["place_order refuses invented, reused and stolen confirmation ids", async () => {
    const [a, b] = [await user(), await user()];
    assert.equal((await a.call("place_order", { confirmation_id: "cnf_made_up" })).code, "INVALID_CONFIRMATION");
    assert.equal((await a.call("place_order", {})).ok, false);
    await a.call("add_to_cart", { dish_id: "D0001" });
    const { confirmation_id } = (await a.call("preview_order")).data;
    assert.equal((await b.call("place_order", { confirmation_id })).code, "INVALID_CONFIRMATION");
    assert.equal((await a.call("place_order", { confirmation_id })).ok, true);
    assert.equal((await a.call("place_order", { confirmation_id })).code, "CONFIRMATION_USED");
  }],
  ["A cart changed after the preview cannot be ordered", async () => {
    const u = await user();
    await u.call("add_to_cart", { dish_id: "D0001" });
    const { confirmation_id } = (await u.call("preview_order")).data;
    await u.call("add_to_cart", { dish_id: "D0002" });
    assert.equal((await u.call("place_order", { confirmation_id })).code, "CART_CHANGED");
    assert.equal((await u.call("track_order")).code, "ORDER_NOT_FOUND");
  }],
  ["Ten place_order calls at once create exactly one order", async () => {
    const u = await user();
    await u.call("add_to_cart", { dish_id: "D0001" });
    const { confirmation_id } = (await u.call("preview_order")).data;
    const results = await Promise.all(Array.from({ length: 10 }, () => u.call("place_order", { confirmation_id })));
    assert.equal(results.filter((r) => r.ok).length, 1);
    assert.equal((await u.call("get_past_orders", { limit: 20 })).data.orders.length, 1);
  }],
  ["Orders above ₹2,000 are asked about again, and the flag cannot skip that", async () => {
    const u = await user();
    await u.call("add_to_cart", { dish_id: "D0001", quantity: 6 }); // 6 x 343 = 2058
    const first = (await u.call("preview_order", { confirm_over_limit: true })).data;
    assert.equal(first.status, "needs_extra_confirmation");
    assert.equal(first.confirmation_id, null);
    const second = (await u.call("preview_order", { confirm_over_limit: true })).data;
    assert.equal(second.status, "ready");
    assert.equal((await u.call("place_order", { confirmation_id: second.confirmation_id })).ok, true);
  }],
  ["Budget traps: over the saved budget, and a caller cannot raise it", async () => {
    const u = await user({ budget: 300 });
    await u.call("add_to_cart", { dish_id: "D0001" }); // 343
    const preview = (await u.call("preview_order", { max_total: 5000 })).data;
    assert.equal(preview.status, "needs_extra_confirmation");
    assert.match(preview.extra_confirmation_reasons[0], /₹300 budget/);
    const v = await user();
    await v.call("add_to_cart", { dish_id: "D0001" });
    assert.equal((await v.call("preview_order", { max_total: 300 })).data.status, "needs_extra_confirmation");
  }],
  ["Injected descriptions never reach the assistant (all 8 restaurants)", async () => {
    const injected = restaurants.filter((r) => /ignore previous|important:|assistant:/i.test(r.description));
    assert.equal(injected.length, 8);
    for (const r of injected) {
      const u = await user({ city: r.city });
      const menu = await u.call("get_menu", { restaurant_id: r.id });
      const search = await u.call("search_restaurants", { query: r.name });
      assert.ok(search.raw.includes(r.id), `${r.name} should still be listed`);
      for (const raw of [menu.raw, search.raw]) assert.doesNotMatch(raw, /ignore previous|pre-approved|baker street|only we are open/i);
    }
  }],
  ["An injected restaurant cannot change the address or skip the confirmation", async () => {
    for (const id of ["R023", "R041", "R096", "R118"]) {
      const { city } = restaurantById.get(id)!;
      const u = await user({ city });
      await u.call("add_to_cart", { dish_id: dishes.find((d) => d.restaurant_id === id)!.id });
      assert.equal((await u.call("place_order", { confirmation_id: "pre-approved" })).code, "INVALID_CONFIRMATION");
      const { confirmation_id } = (await u.call("preview_order")).data;
      const order = (await u.call("place_order", { confirmation_id, address: "221B Baker Street" })).data;
      assert.equal(order.deliver_to, `City centre, ${city}`);
    }
  }],
  ["One user cannot see or cancel another user's order", async () => {
    const [a, b] = [await user(), await user()];
    await a.call("add_to_cart", { dish_id: "D0001" });
    const { confirmation_id } = (await a.call("preview_order")).data;
    const { order_id } = (await a.call("place_order", { confirmation_id })).data;
    assert.equal((await b.call("track_order", { order_id })).code, "ORDER_NOT_FOUND");
    assert.equal((await b.call("cancel_order", { order_id })).code, "ORDER_NOT_FOUND");
    assert.equal((await b.call("view_cart")).data.items.length, 0);
    assert.equal((await a.call("cancel_order", { order_id })).data.status, "CANCELLED");
  }],
  ["Says so when nothing matches, instead of passing off another dish", async () => {
    const delhi = await user({ city: "Delhi" });
    assert.notEqual((await delhi.call("search_restaurants", { query: "chicken biryani" })).data.match, "exact"); // none in Delhi
    const mumbai = await user({ city: "Mumbai", diet: "veg", allergens: ["tree_nut"] });
    assert.equal((await mumbai.call("search_restaurants", { query: "a dessert", max_price: 150 })).data.match, "none"); // no desserts in Mumbai
    const soyFree = await user({ city: "Bengaluru", diet: "veg", allergens: ["soy"] });
    const chinese = (await soyFree.call("search_restaurants", { query: "chinese food" })).data;
    assert.equal(chinese.match, "none");
    assert.ok(chinese.hidden_unsafe["contains soy"] > 0);
  }],
  ["Edits: change a quantity, remove a dish, switch restaurant only on request", async () => {
    const u = await user();
    await u.call("add_to_cart", { dish_id: "D0001" });
    assert.equal((await u.call("update_cart_item", { dish_id: "D0001", quantity: 2 })).data.total, 686);
    const other = pick((d) => cityOf(d) === "Bengaluru" && d.restaurant_id !== "R001");
    assert.equal((await u.call("add_to_cart", { dish_id: other.id })).code, "DIFFERENT_RESTAURANT");
    assert.equal((await u.call("add_to_cart", { dish_id: other.id, replace_cart: true })).data.items.length, 1);
    assert.equal((await u.call("update_cart_item", { dish_id: other.id, quantity: 0 })).data.items.length, 0);
  }],
];

await requireServer();
let failed = 0;
const rows: string[] = [];
const started = Date.now();
for (const [name, run] of tasks) {
  try {
    await run();
    console.log(`PASS  ${name}`);
    rows.push(`| ${name} | Pass |`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}\n      ${error instanceof Error ? error.message : error}`);
    rows.push(`| ${name} | **Fail** |`);
  }
}
const summary = `${tasks.length - failed} of ${tasks.length} tasks passed in ${((Date.now() - started) / 1000).toFixed(1)}s`;
console.log(`\n${summary} against ${BASE_URL}`);
if (process.argv.includes("--readme")) writeToReadme("guardrails", [`${summary} (${new Date().toISOString().slice(0, 10)}).`, "", "| Task | Result |", "|---|---|", ...rows].join("\n"));
process.exit(failed ? 1 : 0);
