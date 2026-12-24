import { allergenName, dietName } from "../api";
import type { Diet, Options, Profile } from "../types";

interface Props {
  value: Profile;
  options: Options;
  onChange: (next: Profile) => void;
}

/** Diet, allergies, address and budget. Used when signing up and when editing later. */
export function ProfileFields({ value, options, onChange }: Props) {
  const set = (change: Partial<Profile>) => onChange({ ...value, ...change });
  const areas = ["City centre", ...(options.cities[value.city] ?? [])];
  const toggle = (allergen: string) =>
    set({ allergens: value.allergens.includes(allergen) ? value.allergens.filter((a) => a !== allergen) : [...value.allergens, allergen] });

  return (
    <div className="grid gap-5">
      <fieldset>
        <legend className="mb-1.5 font-semibold">What do you eat?</legend>
        <div className="grid grid-cols-2 gap-2">
          {options.diets.map((diet: Diet) => (
            <label key={diet} className="flex min-h-11 items-center gap-2 rounded-lg border border-steel-dark bg-paper px-3 has-checked:border-leaf has-checked:bg-leaf-pale">
              <input type="radio" name="diet" className="accent-leaf" checked={value.diet === diet} onChange={() => set({ diet })} />
              {dietName[diet]}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="font-semibold">Any allergies?</legend>
        <p className="mb-1.5 text-soft">Genie can never add these to your cart.</p>
        <div className="flex flex-wrap gap-2">
          {options.allergens.map((allergen) => (
            <label key={allergen} className="flex min-h-10 cursor-pointer items-center rounded-full border border-steel-dark bg-paper px-4 capitalize has-checked:border-chilli has-checked:bg-chilli-pale has-checked:font-semibold has-checked:text-chilli has-focus-visible:outline-3 has-focus-visible:outline-turmeric">
              <input type="checkbox" className="sr-only" checked={value.allergens.includes(allergen)} onChange={() => toggle(allergen)} />
              {allergenName(allergen)}
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-2 gap-3">
        <label className="grid gap-1 font-semibold">
          City
          <select className="field font-normal" value={value.city} onChange={(e) => set({ city: e.target.value, area: "City centre" })}>
            {Object.keys(options.cities).map((city) => <option key={city}>{city}</option>)}
          </select>
        </label>
        <label className="grid gap-1 font-semibold">
          Area
          <select className="field font-normal" value={value.area} onChange={(e) => set({ area: e.target.value })}>
            {areas.map((area) => <option key={area}>{area}</option>)}
          </select>
        </label>
      </div>
      <label className="grid gap-1 font-semibold">
        Flat and street
        <input className="field font-normal" autoComplete="street-address" maxLength={200} value={value.address_line} onChange={(e) => set({ address_line: e.target.value })} placeholder="12, 3rd Cross Road" />
      </label>
      <label className="grid gap-1 font-semibold">
        Usual budget per order, in rupees
        <input className="field font-normal" type="number" min={50} max={100000} value={value.budget ?? ""} onChange={(e) => set({ budget: e.target.value ? Number(e.target.value) : null })} placeholder="Leave empty for no limit" />
      </label>
    </div>
  );
}
