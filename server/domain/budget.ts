const BUDGET =
  /(?:under|below|less than|within|max(?:imum)?(?: of)?|up ?to|at most|not more than|budget(?: is| of)?|limit(?: is| of)?)\s*(?:₹|rs\.?|inr|rupees)?\s*(\d{2,5})(?!\d)(?!\s*(?:-\s*)?(?:min|km|kilo|hour|hr|sec|star))/i;
const BUDGET_HINDI = /(\d{2,5})\s*(?:₹|rs\.?|rupees?|rupaye|rupay)?\s*(?:ke andar|se kam|tak|ke niche)/i;

/** "under 300" -> 300. Read by code, so the budget holds even if the model forgets to pass it on. */
export function statedBudget(text: string): number | null {
  const found = text.match(BUDGET)?.[1] ?? text.match(BUDGET_HINDI)?.[1];
  const amount = Number(found);
  return found && amount >= 50 ? amount : null;
}
