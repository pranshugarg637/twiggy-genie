import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart, type UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState, type FormEvent, type RefObject } from "react";
import { api, rupees } from "../api";
import type { Suggestions, User } from "../types";
import { canListen, speak, useVoice, type VoiceLanguage } from "../useVoice";
import { Message, textOf } from "./Message";

const CART_TOOLS = ["add_to_cart", "update_cart_item", "place_order"];

/** The server answers errors with JSON. Show the sentence inside it, not the JSON. */
function readable(error: Error) {
  try {
    return JSON.parse(error.message).error.message as string;
  } catch {
    return error.message.startsWith("Genie") ? error.message : "Genie could not answer. Check your connection and try again.";
  }
}

interface Props {
  user: User;
  initialMessages: UIMessage[];
  hasModel: boolean;
  onCartChange: () => void;
  onTurnEnd: () => void;
  sendRef: RefObject<(text: string) => void>;
}

export function Chat({ user, initialMessages, hasModel, onCartChange, onTurnEnd, sendRef }: Props) {
  const [input, setInput] = useState("");
  const [notice, setNotice] = useState("");
  const [language, setLanguage] = useState<VoiceLanguage>("en-IN");
  const [ideas, setIdeas] = useState<Suggestions | null>(null);
  const spokenTo = useRef(false);
  const bottom = useRef<HTMLDivElement>(null);

  const transport = useMemo(
    () => new DefaultChatTransport({ api: "/api/chat", prepareSendMessagesRequest: ({ messages }) => ({ body: { text: textOf(messages.at(-1)!) } }) }),
    [],
  );
  const { messages, sendMessage, status, error, clearError } = useChat({
    messages: initialMessages,
    transport,
    onFinish: ({ message }) => {
      onTurnEnd();
      if (spokenTo.current) speak(textOf(message) || question(message));
    },
  });
  const busy = status === "submitted" || status === "streaming";

  const send = (text: string, spoken = false) => {
    if (!text.trim() || busy) return;
    spokenTo.current = spoken;
    setNotice("");
    clearError();
    void sendMessage({ text: text.trim() });
    setInput("");
  };
  useEffect(() => {
    sendRef.current = (text) => send(text);
  });
  const voice = useVoice((text) => send(text, true), setNotice);

  // Refresh the ticket the moment a cart tool finishes, not only at the end of the reply.
  const cartChanges = messages.flatMap((m) => m.parts).filter((p) => isToolUIPart(p) && p.state === "output-available" && CART_TOOLS.includes(getToolName(p))).length;
  useEffect(() => { if (cartChanges > 0) onCartChange(); }, [cartChanges, onCartChange]);

  useEffect(() => {
    // Braces matter: newer browsers return a promise here, and React would treat it as a cleanup function.
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages, status]);
  useEffect(() => {
    if (messages.length === 0) api<Suggestions>("/suggestions").then(setIdeas).catch(() => {});
  }, [messages.length, user.profile]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    send(input);
  };

  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <div className="flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-end gap-5 px-4 py-6">
          {messages.length === 0 && <Welcome name={user.name} ideas={ideas} disabled={busy} onPick={send} />}
          {messages.map((message, index) => (
            <Message key={message.id} message={message} isLast={index === messages.length - 1} busy={busy} onReply={send} onCartChange={onCartChange} />
          ))}
          {busy && <p className="blink text-soft" role="status">{status === "submitted" ? "Genie is thinking…" : "Genie is still working…"}</p>}
          {error && <p role="alert" className="rounded-lg bg-chilli-pale px-4 py-3 text-chilli">{readable(error)}</p>}
          {!hasModel && <p className="rounded-lg bg-turmeric-pale px-4 py-3">Genie needs an AI key before it can chat. Add GOOGLE_GENERATIVE_AI_API_KEY on the server and restart it.</p>}
          <div ref={bottom} />
        </div>
      </div>

      <form onSubmit={submit} className="border-t border-steel-dark bg-paper px-4 py-3">
        <div className="mx-auto max-w-3xl">
          {notice && <p role="status" className="mb-2 text-chilli">{notice}</p>}
          <div className="flex items-center gap-1.5 sm:gap-2">
            <label className="sr-only" htmlFor="message">Message to Genie</label>
            <input
              id="message"
              className="field min-h-12 min-w-0 flex-1"
              value={voice.listening ? voice.heard : input}
              readOnly={voice.listening}
              onChange={(e) => setInput(e.target.value)}
              placeholder={voice.listening ? "Listening…" : "Kuch teekha, ₹300 se kam…"}
              maxLength={1000}
              autoComplete="off"
            />
            {canListen && (
              <>
                <button type="button" className="btn btn-plain min-h-12 w-11 px-0 sm:w-14" onClick={() => setLanguage(language === "en-IN" ? "hi-IN" : "en-IN")} aria-label={`Voice language: ${language === "en-IN" ? "English" : "Hindi"}. Tap to change`}>
                  {language === "en-IN" ? "EN" : "हिं"}
                </button>
                <button type="button" className={`btn min-h-12 w-11 px-0 sm:w-12 ${voice.listening ? "bg-chilli text-white" : "btn-plain"}`} disabled={busy} onClick={() => (voice.listening ? voice.stop() : voice.listen(language))} aria-label={voice.listening ? "Stop listening" : "Speak your order"}>
                  <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
                </button>
              </>
            )}
            <button className="btn btn-main min-h-12 px-3 sm:px-4" disabled={busy || voice.listening || !input.trim()}>Send</button>
          </div>
        </div>
      </form>
    </main>
  );
}

const question = (message: UIMessage) => {
  const part = message.parts.find((p) => isToolUIPart(p) && getToolName(p) === "ask_user");
  return part && isToolUIPart(part) ? ((part.input as { question?: string })?.question ?? "") : "";
};

function Welcome({ name, ideas, disabled, onPick }: { name: string; ideas: Suggestions | null; disabled: boolean; onPick: (text: string) => void }) {
  return (
    <div className="my-auto py-8">
      <h2 className="font-display text-4xl leading-tight font-bold text-balance sm:text-5xl">What are you hungry for, {name.split(" ")[0]}?</h2>
      <p className="mt-2 max-w-prose text-lg text-soft">Name a dish, a budget or a mood. English, Hindi and Hinglish all work.</p>
      {ideas && (ideas.dishes.length > 0 || ideas.usual) && (
        <div className="mt-6">
          <p className="mb-2 font-semibold">Good for {ideas.meal}</p>
          <div className="flex flex-wrap gap-2">
            {ideas.usual && <button className="chip bg-turmeric-pale" disabled={disabled} onClick={() => onPick("My usual, please")}>Your usual: {ideas.usual.name}</button>}
            {ideas.dishes.map((dish) => (
              <button key={dish.dish_id} className="chip" disabled={disabled} onClick={() => onPick(`${dish.name} from ${dish.restaurant}`)}>
                {dish.name}, {rupees(dish.price)}, {dish.eta_minutes} min
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
