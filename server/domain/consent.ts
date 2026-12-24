/**
 * Did the user clearly say yes? Used to decide whether Genie may place an order,
 * so it is strict: anything mixed ("yes but make it two") counts as not a yes,
 * and Genie shows a new preview instead.
 */
const YES =
  /^(yes|y|yep|yeah|yup|ya|ok|okay|sure|confirm|confirmed|proceed|go ahead|go for it|place it|place (the|my|this) order|order it|do it|done|perfect|haa?n|haa?n ?ji|ji|ji haa?n|bilkul|pakka|haan pakka|(i am|i m|im) sure|(i am|i m|im) (absolutely |very )?sure|absolutely|definitely|the+k hai|thik hai|kar do|kardo|order kar do|order kardo|mangwa do|mangwa lo|हाँ|हां|जी|जी हाँ|जी हां|ठीक है|कर दो|ऑर्डर कर दो|बिल्कुल|👍|✅)$/u;

const EXTRAS = /\b(please|pls|plz|thanks|thank you|now|genie|bhai|yaar|and|it|looks good|sounds good|that works)\b/gu;

export function isClearYes(text: string): boolean {
  const cleaned = text.toLowerCase().replace(/[.,!'"“”]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.length > 60) return false;
  if (YES.test(cleaned)) return true;

  // "yes, place the order please" -> every piece must itself be a yes.
  const pieces = text.toLowerCase().split(/[.,!]+/).map((p) => p.replace(EXTRAS, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  if (pieces.length > 0 && pieces.every((piece) => YES.test(piece))) return true;

  // "yes place the order", "haan kar do"
  const [first = "", ...rest] = cleaned.replace(EXTRAS, " ").replace(/\s+/g, " ").trim().split(" ");
  return YES.test(first) && (rest.length === 0 || YES.test(rest.join(" ")));
}
