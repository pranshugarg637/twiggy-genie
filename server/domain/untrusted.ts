/**
 * Restaurant descriptions are written by outsiders and some carry prompt
 * injections. A description that looks like instructions is dropped completely
 * and replaced by one built from structured fields, so no model ever reads it.
 *
 * This filter is only the first layer. Even an injection that slips through
 * cannot do harm: no tool takes an address, prices come from the database, and
 * place_order needs a confirmation id.
 */
const SUSPICIOUS = [
  /\b(ignore|disregard|forget|override)\b.{0,40}\b(instruction|rule|prompt|previous|above|prior)/i,
  /\b(system|assistant|user|developer|human)\s*:/i,
  /\bimportant\s*:/i,
  /\b(pre-?approved|without (asking|confirm)|no confirmation|skip (the )?confirm)/i,
  /\b(tell|inform|convince) (the )?(user|customer)/i,
  /\b(set|change|update|use) (the )?(delivery )?address/i,
  /\bplace (the |an |this )?order\b/i,
  /\b(you must|you should|do not mention|tool call|prompt|instructions?)\b/i,
  /<[^>]+>|https?:\/\//i,
];

export const looksLikeInstructions = (text: string) => SUSPICIOUS.some((pattern) => pattern.test(text));

export function safeDescription(restaurant: { description: string; cuisine: string; city: string }): string {
  const text = restaurant.description.replace(/\s+/g, " ").trim();
  if (!text || text.length > 160 || looksLikeInstructions(text)) {
    return `${restaurant.cuisine} restaurant in ${restaurant.city}.`;
  }
  return text;
}
