import { getToolName, isToolUIPart, type UIMessage } from "ai";
import { isToolError, type Order, type Preview } from "../types";
import { OrderTicket } from "./OrderTicket";
import { OrderTracker } from "./OrderTracker";
import { ToolTrace } from "./ToolTrace";

export const textOf = (message: UIMessage) => message.parts.filter((p) => p.type === "text").map((p) => p.text).join("\n").trim();

interface Props {
  message: UIMessage;
  isLast: boolean;
  busy: boolean;
  onReply: (text: string) => void;
  onCartChange: () => void;
}

export function Message({ message, isLast, busy, onReply, onCartChange }: Props) {
  if (message.role === "user") {
    return <p className="ml-auto max-w-[85%] rounded-2xl rounded-br-sm bg-leaf px-4 py-2.5 whitespace-pre-wrap text-white">{textOf(message)}</p>;
  }

  const tools = message.parts.filter(isToolUIPart);
  const done = tools.filter((t) => t.state === "output-available");
  // Several previews can happen in one reply. Only the last one still counts.
  const lastPreview = done.filter((t) => getToolName(t) === "preview_order" && !isToolError(t.output)).at(-1);
  const placed = done.find((t) => getToolName(t) === "place_order" && !isToolError(t.output));
  const canAnswer = isLast && !busy;

  return (
    <article className="flex max-w-[95%] flex-col gap-3" aria-label="Genie">
      {tools.length > 0 && <ToolTrace parts={tools} />}
      {message.parts.map((part, index) => {
        if (part.type === "text") return part.text.trim() ? <p key={index} className="max-w-prose text-lg leading-relaxed whitespace-pre-wrap">{part.text.trim()}</p> : null;
        if (!isToolUIPart(part) || getToolName(part) !== "ask_user" || part.state === "input-streaming") return null;
        const { question, options = [] } = part.input as { question: string; options?: string[] };
        return (
          <div key={index}>
            <p className="max-w-prose text-lg">{question}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {options.map((option) => <button key={option} className="chip" disabled={!canAnswer} onClick={() => onReply(option)}>{option}</button>)}
            </div>
          </div>
        );
      })}
      {lastPreview && !placed && <OrderTicket preview={lastPreview.output as Preview} active={canAnswer} onReply={onReply} />}
      {placed && <OrderTracker initial={placed.output as Order} onChange={onCartChange} />}
    </article>
  );
}
