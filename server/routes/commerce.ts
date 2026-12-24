import { Router } from "express";
import { z } from "zod";
import { inputs } from "../mcp/schemas.js";
import { TERMINAL } from "../domain/lifecycle.js";
import { addToCart, clearCart, updateCartItem, viewCart } from "../services/cart.js";
import { getMenu, searchRestaurants } from "../services/catalog.js";
import { placeOrder, previewOrder } from "../services/checkout.js";
import { cancelOrder, listOrders, trackOrder } from "../services/orders.js";
import { suggestFor } from "../services/suggestions.js";
import { requireUser } from "./auth.js";

/** The REST API. It calls the same services as the MCP tools, so the same rules apply. */
export const commerceRoutes = Router();
commerceRoutes.use(requireUser);

const flag = z.enum(["true", "false"]).transform((v) => v === "true").optional();
const num = z.coerce.number().optional();
const searchQuery = z.object({
  query: z.string().max(200).optional(),
  cuisine: z.string().max(40).optional(),
  veg_only: flag,
  include_closed: flag,
  max_price: num,
  min_rating: num,
  max_eta_minutes: num,
  min_spice: num,
  max_spice: num,
  limit: num,
  sort_by: z.enum(["best_match", "price", "rating", "eta"]).optional(),
});

commerceRoutes.get("/restaurants", async (req, res) => void res.json(await searchRestaurants(req.user!.profile, searchQuery.parse(req.query))));
commerceRoutes.get("/restaurants/:id/menu", async (req, res) => void res.json(await getMenu(req.user!.profile, req.params.id)));
commerceRoutes.get("/suggestions", async (req, res) => void res.json(await suggestFor(req.user!)));

commerceRoutes.get("/cart", async (req, res) => void res.json(await viewCart(req.user!)));
commerceRoutes.post("/cart/items", async (req, res) => void res.json(await addToCart(req.user!, inputs.add_to_cart.parse(req.body))));
commerceRoutes.patch("/cart/items/:dishId", async (req, res) => {
  res.json(await updateCartItem(req.user!, inputs.update_cart_item.parse({ ...req.body, dish_id: req.params.dishId })));
});
commerceRoutes.delete("/cart", async (req, res) => void res.json(await clearCart(req.user!)));

commerceRoutes.post("/orders/preview", async (req, res) => void res.json(await previewOrder(req.user!, inputs.preview_order.parse(req.body ?? {}))));
commerceRoutes.post("/orders", async (req, res) => {
  const { confirmation_id } = inputs.place_order.parse(req.body);
  res.status(201).json(await placeOrder(req.user!, confirmation_id));
});
commerceRoutes.get("/orders", async (req, res) => void res.json(await listOrders(req.user!, 20)));
commerceRoutes.get("/orders/:id", async (req, res) => void res.json(await trackOrder(req.user!, req.params.id)));
commerceRoutes.post("/orders/:id/cancel", async (req, res) => void res.json(await cancelOrder(req.user!, req.params.id)));

/**
 * Live tracking with Server-Sent Events. It closes after 4 minutes, because
 * serverless hosts limit long requests; the browser reconnects by itself.
 */
commerceRoutes.get("/orders/:id/stream", async (req, res) => {
  const user = req.user!;
  let order = await trackOrder(user, req.params.id); // a 404 is sent before the stream opens

  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  const send = () => res.write(`data: ${JSON.stringify(order)}\n\n`);
  send();

  const stopAt = Date.now() + 240_000;
  let open = true;
  req.on("close", () => (open = false));
  while (open && !TERMINAL.includes(order.status) && Date.now() < stopAt) {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    if (!open) break;
    try {
      const latest = await trackOrder(user, order.order_id);
      if (latest.status !== order.status) {
        order = latest;
        send();
      } else res.write(": still here\n\n");
    } catch {
      break; // the browser reconnects
    }
  }
  res.end();
});
