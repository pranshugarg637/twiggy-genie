/** The mark every food packet in India carries: green dot for veg, brown triangle for non-veg. */
export function VegMark({ type }: { type: string }) {
  const [color, label] = type === "veg" ? ["#0b7a3b", "Vegetarian"] : type === "egg" ? ["#c98a00", "Contains egg"] : ["#8b3a1a", "Non-vegetarian"];
  return (
    <svg viewBox="0 0 16 16" className="mt-1 size-4 shrink-0" role="img" aria-label={label}>
      <rect x="1" y="1" width="14" height="14" rx="2" fill="#fff" stroke={color} strokeWidth="1.6" />
      {type === "nonveg" ? <path d="M8 4.200 12 11.500H4Z" fill={color} /> : <circle cx="8" cy="8" r="3.600" fill={color} />}
    </svg>
  );
}
