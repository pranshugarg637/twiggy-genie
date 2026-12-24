import { getToolName, type DynamicToolUIPart, type ToolUIPart } from "ai";
import { rupees } from "../api";
import { isToolError } from "../types";

type Part = ToolUIPart | DynamicToolUIPart;

/** One plain sentence per tool call, so anyone can follow what Genie did. */
function describe(part: Part): string {
  const name = getToolName(part);
  const input = (part.input ?? {}) as Record<string, any>;
  const output = part.state === "output-available" ? (part.output as Record<string, any>) : null;
  if (output && isToolError(output)) return output.error.message;

  switch (name) {
    case "search_restaurants": {
      const limits = [input.max_price && `under ${rupees(input.max_price)}`, input.max_eta_minutes && `within ${input.max_eta_minutes} min`, input.min_spice >= 3 && "spicy", input.cuisine].filter(Boolean).join(", ");
      const what = [input.query && `“${input.query}”`, limits].filter(Boolean).join(", ") || "nearby food";
      if (!output) return `Searching ${what}`;
      const result = output.match === "exact" ? `${output.total_restaurants} ${output.total_restaurants === 1 ? "restaurant" : "restaurants"} found` : output.match === "similar_only" ? "no exact match, similar dishes found" : "nothing found";
      return `Searched ${what}: ${result}`;
    }
    case "get_menu": return output ? `Read the menu of ${output.restaurant.name}` : "Reading the menu";
    case "add_to_cart": return output ? `Added to the cart, now ${rupees(output.total)}` : "Adding to the cart";
    case "update_cart_item": return output ? `Changed the cart, now ${rupees(output.total)}` : "Changing the cart";
    case "view_cart": return output ? `Checked the cart: ${output.item_count} ${output.item_count === 1 ? "item" : "items"}` : "Checking the cart";
    case "preview_order": return output ? (output.status === "ready" ? "Prepared the order for your yes" : "Needs one more check from you") : "Preparing the order";
    case "place_order": return output ? "Placed the order" : "Placing the order";
    case "track_order": return output ? `Checked the order: ${output.message}` : "Checking the order";
    case "cancel_order": return output ? "Cancelled the order" : "Cancelling the order";
    case "get_past_orders": return output ? "Looked at your past orders" : "Looking at your past orders";
    case "ask_user": return "Asked you a question";
    default: return name;
  }
}

export function ToolTrace({ parts }: { parts: Part[] }) {
  return (
    <ul className="grid gap-0.5 border-l-2 border-steel-dark pl-3 text-base text-soft">
      {parts.map((part) => {
        const running = part.state === "input-streaming" || part.state === "input-available";
        const failed = part.state === "output-error" || (part.state === "output-available" && isToolError(part.output));
        return (
          <li key={part.toolCallId}>
            <details>
              <summary className={`cursor-pointer rounded marker:text-steel-dark ${failed ? "text-chilli" : ""} ${running ? "blink" : ""}`}>{part.state === "output-error" ? "This step failed" : describe(part)}</summary>
              <div className="my-2 grid gap-2 rounded-lg bg-paper p-3 text-sm">
                <p className="font-semibold text-ink">{getToolName(part)}</p>
                <pre className="overflow-x-auto whitespace-pre-wrap">{JSON.stringify(part.input ?? {}, null, 2)}</pre>
                {part.state === "output-available" && <pre className="max-h-60 overflow-auto border-t border-steel-dark pt-2 whitespace-pre-wrap">{JSON.stringify(part.output, null, 2)}</pre>}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
