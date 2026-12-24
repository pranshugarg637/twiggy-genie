import { useState } from "react";
import { api, messageOf } from "../api";
import type { Options, Profile, User } from "../types";
import { Dialog } from "./Dialog";
import { ProfileFields } from "./ProfileFields";

export function ProfileDialog({ user, options, onClose, onSaved }: { user: User; options: Options; onClose: () => void; onSaved: (user: User) => void }) {
  const [profile, setProfile] = useState<Profile>(user.profile);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onSaved(await api<User>("/me/profile", { method: "PATCH", body: profile }));
      onClose();
    } catch (problem) {
      setError(messageOf(problem));
      setBusy(false);
    }
  };
  return (
    <Dialog title="Your food profile" onClose={onClose}>
      <ProfileFields value={profile} options={options} onChange={setProfile} />
      {error && <p role="alert" className="mt-4 text-chilli">{error}</p>}
      <button className="btn btn-main mt-6 w-full" disabled={busy} onClick={save}>Save profile</button>
    </Dialog>
  );
}
