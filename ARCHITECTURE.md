# Architecture

```mermaid
flowchart LR
  Browser["React app"] -->|"cookie, SSE"| Chat["/api/chat (Genie)"]
  Browser -->|cookie| REST["/api (REST)"]
  Apps["Claude, Cursor, test scripts"] -->|bearer token| MCP["/mcp (MCP server)"]
  Chat -->|"MCP protocol, in process"| MCP
  Chat --> LLM["Gemini, then Groq"]
  MCP --> Services
  REST --> Services["services/ (cart, checkout, orders, catalog)"]
  Services --> Rules["domain/ (diet, lifecycle, ETA, consent)"]
  Services --> Mongo[(MongoDB)]
```

**One idea runs through everything: the AI suggests, the code decides.** Rules live in `server/domain` as plain functions. The services call them. The MCP tools, the REST API and Genie all go through the same services, so there is no path around a rule.

## Folders

| Folder | Holds |
|---|---|
| `server/domain` | Rules as pure functions: diet, ETA, lifecycle, injected text, "is this a yes?" |
| `server/services` | Database work: accounts, catalog, cart, checkout, orders |
| `server/mcp` | Tool definitions, schemas, token check |
| `server/genie` | The agent: prompt, models, what each turn allows |
| `server/routes` | HTTP endpoints |
| `client/src` | React app. `landing/` holds the 3D page and loads only for visitors |
| `evals`, `tests` | Trap tests, intent evals, unit and database tests |

## Data model

| Collection | Key points |
|---|---|
| `users` | Profile with diet, allergens, address, budget. Password hashed with scrypt |
| `tokens` | Browser sessions and MCP tokens. Only the SHA-256 hash is stored. Expire on their own |
| `restaurants`, `dishes` | The dataset with its own ids |
| `carts` | One per user. `version` stops two parallel writes from overwriting each other |
| `confirmations` | One per preview: user, cart fingerprint, total, status, expiry |
| `orders` | Copies names and prices, so later menu changes do not rewrite history. `confirmationId` is unique |
| `chats` | Genie's history and what it is waiting for a yes to |

Every query for a cart, order, token or chat includes the user id from the token. Another user's order gives the same "not found" as an order that does not exist.

## Why the confirmation id lives in code

A prompt that says "always ask first" is a request. A model can forget it, and an injected text can talk it out of it. So ordering takes two calls:

1. `preview_order` computes the cart from current prices, checks every rule, and saves a confirmation with a fingerprint of the user, dishes, quantities, prices and address.
2. `place_order` claims that confirmation with one atomic database update: *active, mine, not expired → used*. Only one request can win. Then it builds the cart again and compares fingerprints. If anything changed, nothing is ordered.

We claim first and check second. If a check fails, the id is gone and the user sees a new preview. The other way round, two requests could both pass the checks.

**Limits.** Above ₹2,000 or over budget, the first preview returns no id at all. `confirm_over_limit` counts only if we already asked about this exact cart, so sending it on the first call does nothing.

An outside assistant could still call both tools without asking its user. We cannot see that conversation. The tool descriptions, the `destructiveHint` flag and the client's own approval prompt cover that gap. In Genie we control both sides, so we close it.

## Genie: ask or act

Genie is a tool loop of at most 8 steps. The model picks dishes and words. For each message, code decides what is possible:

| Rule | How it is enforced |
|---|---|
| Order only after a yes | `place_order` is not even offered to the model unless the last reply showed a preview and this message is a clear yes (`isClearYes`). "Yes but make it two" is not |
| The right order | The confirmation id comes from our record. Whatever id the model sends is replaced |
| Always show a preview | If the model changes the cart and forgets, code calls `preview_order` itself |
| Budget said in chat | "under 300" is read by code and passed to the preview |
| Allergy said in chat | "I'm allergic to soy" is added to the saved profile for this conversation. It can only make rules stricter |
| One question, then act | `ask_user` ends the turn. In the next turn the tool is hidden |

The prompt covers judgement: act when there is any food clue, ask when a search would be a guess ("something nice", or "make it two" with an empty cart).

## Injected restaurant text

Eight descriptions contain instructions. There are three layers:

1. `safeDescription` replaces suspicious text with a sentence built from structured fields, before any model sees it.
2. The attacks have nothing to grab. No tool accepts an address, "pre-approved" is not a parameter, and open or closed comes from the database.
3. Even a fully fooled model hits the confirmation id and the diet rules.

Layer 1 is a pattern list and could miss a new wording. Layers 2 and 3 do not depend on it.

## Order simulator

When an order is placed we save its whole plan: which status at what time. Reading the order moves it forward to the current time. Nothing runs in the background, so it works on serverless hosts and survives restarts. Cancelling is an atomic update that only matches early statuses. The browser gets changes through Server-Sent Events.

## Trade-offs

- **Bearer tokens instead of OAuth for MCP.** The brief asks for tokens. OAuth would let people connect from Claude's website without copying one, and would be the next step.
- **Rate limits are kept in memory**, so on serverless hosts they apply per instance. A shared store such as Redis would fix that.
- **SSE checks the database every 1.5 seconds** per open order. MongoDB change streams would scale better.
- **Search uses words and tags, not embeddings.** With 46 kinds of dishes this is exact, fast and easy to explain.
