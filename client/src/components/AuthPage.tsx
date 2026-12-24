import { useState, type FormEvent } from "react";
import { api, messageOf } from "../api";
import type { Options, Profile } from "../types";
import { ProfileFields } from "./ProfileFields";
import { VegMark } from "./VegMark";

interface Props {
  mode: "signup" | "login";
  options: Options;
  onMode: (page: "home" | "signup" | "login") => void;
  onDone: () => Promise<void>;
}

export function AuthPage({ mode, options, onMode, onDone }: Props) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [profile, setProfile] = useState<Profile>({ diet: "veg", allergens: [], city: "Bengaluru", area: "City centre", address_line: "", budget: null });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(`/auth/${mode}`, { method: "POST", body: mode === "signup" ? { name, email, password, ...profile } : { email, password } });
      await onDone();
    } catch (problem) {
      setError(messageOf(problem));
      setBusy(false);
    }
  };

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[1.1fr_1fr]">
      <section className="flex flex-col justify-between gap-10 bg-leaf p-6 text-white sm:p-10 lg:sticky lg:top-0 lg:h-dvh lg:p-14">
        <button className="w-fit font-display text-2xl font-bold underline-offset-4 hover:underline" onClick={() => onMode("home")}>Twiggy Genie</button>
        <div className="max-w-xl">
          <p className="font-display text-4xl leading-[1.08] font-bold text-balance sm:text-5xl">Tell Genie once what you can and cannot eat.</p>
          <div className="mt-8 hidden max-w-sm gap-4 lg:grid">
            <p className="ml-auto rounded-2xl rounded-br-sm bg-leaf-deep px-4 py-2.5">Something spicy under ₹300, no peanuts, in 30 minutes</p>
            <div className="ticket px-5 pt-4 text-ink">
              <div className="flex items-start justify-between gap-4">
                <span className="flex gap-2"><VegMark type="veg" /><span><b className="block leading-tight">Mysore Masala Dosa</b><span className="text-soft">Spice 4 of 5, arrives in 20 min</span></span></span>
                <b className="numbers">₹272</b>
              </div>
              <p className="mt-3 border-t border-dashed border-steel-dark pt-3">Shall I place it?</p>
            </div>
          </div>
        </div>
        <p className="max-w-md text-white/85">Nothing is ordered until you say yes. Your diet and allergies are checked on every dish.</p>
      </section>

      <main className="mx-auto w-full max-w-lg p-6 sm:p-10">
        <h1 className="font-display text-3xl font-bold">{mode === "signup" ? "Create your account" : "Log in"}</h1>
        <p className="mb-6 text-soft">
          {mode === "signup" ? "Already have one? " : "New here? "}
          <button type="button" className="font-semibold text-leaf underline underline-offset-4" onClick={() => onMode(mode === "signup" ? "login" : "signup")}>
            {mode === "signup" ? "Log in" : "Create an account"}
          </button>
        </p>
        <form onSubmit={submit} className="grid gap-5">
          {mode === "signup" && (
            <label className="grid gap-1 font-semibold">Name<input className="field font-normal" required maxLength={60} autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} /></label>
          )}
          <label className="grid gap-1 font-semibold">Email<input className="field font-normal" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="grid gap-1 font-semibold">
            Password
            <input className="field font-normal" type="password" required minLength={mode === "signup" ? 8 : 1} autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} />
            {mode === "signup" && <span className="font-normal text-soft">At least 8 characters</span>}
          </label>
          {mode === "signup" && <ProfileFields value={profile} options={options} onChange={setProfile} />}
          {error && <p role="alert" className="rounded-lg bg-chilli-pale px-4 py-3 text-chilli">{error}</p>}
          <button className="btn btn-main min-h-12 text-lg" disabled={busy}>{mode === "signup" ? "Create account" : "Log in"}</button>
        </form>
      </main>
    </div>
  );
}
