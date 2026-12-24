import type { UIMessage } from "ai";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { api, ApiError, messageOf } from "./api";
import { AuthPage } from "./components/AuthPage";
import { Workspace } from "./components/Workspace";
import type { Options, User } from "./types";

// The landing page and its 3D code are separate files, so the chat app never downloads them.
const Landing = lazy(() => import("./landing/Landing"));

type Page = "home" | "signup" | "login";
const pageFromAddress = (): Page => (location.hash === "#signup" ? "signup" : location.hash === "#login" ? "login" : "home");

type Session = { user: User; messages: UIMessage[]; hasModel: boolean };

export function App() {
  const [options, setOptions] = useState<Options | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [problem, setProblem] = useState("");
  const [page, setPage] = useState<Page>(pageFromAddress);

  useEffect(() => {
    const follow = () => setPage(pageFromAddress());
    addEventListener("hashchange", follow);
    return () => removeEventListener("hashchange", follow);
  }, []);
  const goTo = (next: Page) => {
    location.hash = next === "home" ? "" : next;
    scrollTo(0, 0);
  };

  const load = useCallback(async () => {
    setState("loading");
    try {
      setOptions(await api<Options>("/options"));
      try {
        const user = await api<User>("/me");
        const chat = await api<{ messages: UIMessage[]; models: string[] }>("/chat");
        setSession({ user, messages: chat.messages, hasModel: chat.models.length > 0 });
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) throw error;
        setSession(null);
      }
      setState("ready");
    } catch (error) {
      setProblem(messageOf(error));
      setState("failed");
    }
  }, []);

  useEffect(() => void load(), [load]);

  if (state === "loading") return <p className="grid min-h-dvh place-items-center bg-leaf text-white/85">Laying the table…</p>;
  if (state === "failed" || !options) {
    return (
      <div className="grid min-h-dvh place-content-center gap-4 p-6 text-center">
        <p>{problem}</p>
        <button className="btn btn-main mx-auto" onClick={load}>Try again</button>
      </div>
    );
  }
  if (!session && page === "home") {
    return (
      <Suspense fallback={<div className="min-h-dvh bg-leaf" />}>
        <Landing onStart={() => goTo("signup")} onLogIn={() => goTo("login")} />
      </Suspense>
    );
  }
  if (!session) return <AuthPage key={page} mode={page === "login" ? "login" : "signup"} options={options} onMode={goTo} onDone={load} />;
  return (
    <Workspace
      key={session.user.id}
      {...session}
      options={options}
      onUser={(user) => setSession({ ...session, user })}
      onLogOut={async () => {
        await api("/auth/logout", { method: "POST" });
        goTo("home");
        await load();
      }}
    />
  );
}
