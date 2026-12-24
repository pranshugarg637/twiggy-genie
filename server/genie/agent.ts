import { createMCPClient } from "@ai-sdk/mcp";
import {
  ToolLoopAgent, convertToModelMessages, createUIMessageStream, generateId, getToolName, hasToolCall, isStepCount, isToolUIPart, toUIMessageStream, tool,
  type ToolSet, type UIMessage,
} from "ai";
import { z } from "zod";
import { config } from "../config.js";
import { isClearYes } from "../domain/consent.js";
import { statedRestrictions, tighten, type FoodProfile } from "../domain/diet.js";
import { authInfoFor, mcpHandler } from "../mcp/server.js";
import { Chat, type ChatDoc, type PendingYes } from "../models/chat.js";
import { User, type UserDoc } from "../models/user.js";
import { viewCart } from "../services/cart.js";
import { usualDishes } from "../services/orders.js";
import { statedBudget } from "../domain/budget.js";
import { openModel } from "./models.js";
import { buildPrompt } from "./prompt.js";

const MAX_STEPS = 8;
const HISTORY_LIMIT = 16;
/** Older messages are dropped, so one chat can never grow past MongoDB's 16 MB document limit. */
const STORED_MESSAGES = 80;
const FULL_DETAIL_REPLIES = 2;

/**
 * Genie is a normal MCP client of our own server. It speaks the real protocol,
 * but the request is handed to the handler directly instead of over the network.
 */
const connectToMcp = (user: UserDoc, restrictions: Partial<FoodProfile>) =>
  createMCPClient({
    transport: {
      type: "http",
      url: "http://twiggy.internal/mcp",
      fetch: (input, init) => mcpHandler.fetch(new Request(input as string | URL, init), { authInfo: authInfoFor(user._id, undefined, restrictions) }),
    },
  });

/** Old replies keep their text but lose tool data, which would cost tokens on every turn. */
function forModel(messages: UIMessage[]): UIMessage[] {
  const recent = messages.slice(-HISTORY_LIMIT);
  const replies = recent.filter((m) => m.role === "assistant");
  const keepTools = new Set(replies.slice(-FULL_DETAIL_REPLIES).map((m) => m.id));
  return recent
    .map((message) => ({
      ...message,
      parts: message.parts.flatMap((part): UIMessage["parts"] => {
        if (part.type === "text") return [part];
        if (!isToolUIPart(part)) return keepTools.has(message.id) ? [part] : [];
        if (getToolName(part) === "ask_user") return [{ type: "text", text: (part.input as { question?: string })?.question ?? "" }];
        return keepTools.has(message.id) ? [part] : [];
      }),
    }))
    .filter((message) => message.parts.some((part) => part.type === "text" || isToolUIPart(part)));
}

type ToolResult = { structuredContent?: unknown; isError?: boolean; content?: { type: string; text?: string }[] };

/** An MCP result is wrapped in protocol fields. The model and the web app only need the data. */
function unwrap(result: ToolResult): Record<string, unknown> {
  if (!result.isError && result.structuredContent) return result.structuredContent as Record<string, unknown>;
  const text = result.content?.find((c) => c.type === "text")?.text ?? "";
  try {
    return JSON.parse(text);
  } catch {
    return { error: { code: "TOOL_ERROR", message: text || "The tool failed." } };
  }
}

export interface TurnStats {
  model: string;
  input_tokens: number;
  output_tokens: number;
  tool_calls: number;
  duration_ms: number;
}
export type GenieMessage = UIMessage<TurnStats>;

export async function runGenie(account: UserDoc, text: string) {
  const startedAt = Date.now();
  const model = openModel(); // fails early when no key is configured
  const chat = ((await Chat.findById(account._id).lean()) as ChatDoc | null) ?? { _id: account._id, messages: [], pending: null, justAsked: false };
  const history = [...(chat.messages as GenieMessage[]), { id: generateId(), role: "user" as const, parts: [{ type: "text" as const, text }] }];

  // ── What this message allows. Decided by code from the user's own words. ──
  const saidYes = isClearYes(text);
  const mayPlace = saidYes && chat.pending?.kind === "place_order";
  const mayAcceptLimit = saidYes && chat.pending?.kind === "accept_limit";
  const mayReplaceCart = saidYes || /\b(new cart|start over|start again|clear|empty|switch|instead|replace|only that|sirf|naya)\b/i.test(text);
  const budget = statedBudget(text) ?? chat.budget ?? null;

  // "I'm allergic to soy" counts even when the profile does not list soy.
  const said = statedRestrictions(text);
  const restrictions = tighten({ diet: "nonveg", allergens: [], ...chat.restrictions }, said);
  const user: UserDoc = { ...account, profile: tighten(account.profile, restrictions) };
  // An allergy is not a mood: save it to the profile, so a new chat or another AI app cannot forget it.
  const newAllergens = (said.allergens ?? []).filter((allergen) => !account.profile.allergens.includes(allergen));
  if (newAllergens.length > 0) await User.updateOne({ _id: account._id }, { $addToSet: { "profile.allergens": { $each: newAllergens } } });

  const turn = { pending: null as PendingYes | null, needsPreview: false, previewed: false, asked: false, placed: false, toolCalls: 0 };

  // A yes to "this is over your limit, are you sure?" is a yes to that exact order, so it can be placed right after the new preview.
  const canPlace = () => !turn.placed && (mayPlace || (mayAcceptLimit && turn.pending?.kind === "place_order"));

  const [client, cart, usuals] = await Promise.all([connectToMcp(user, restrictions), viewCart(user), usualDishes(user)]);
  const mcpTools = (await client.tools()) as ToolSet;

  const callMcp = async (name: string, input: Record<string, unknown>, options: unknown) => {
    turn.toolCalls++;
    const output = unwrap((await mcpTools[name]!.execute!(input as never, options as never)) as ToolResult);
    const failed = "error" in output;

    if ((name === "add_to_cart" || name === "update_cart_item") && !failed) {
      turn.needsPreview = true;
      turn.previewed = false;
      turn.pending = null;
    }
    if (name === "preview_order" && !failed) {
      turn.needsPreview = false;
      turn.previewed = true;
      turn.pending = output.confirmation_id ? { kind: "place_order", confirmationId: String(output.confirmation_id) } : { kind: "accept_limit" };
    }
    if (name === "place_order" && !failed) {
      turn.placed = true;
      turn.pending = null;
    }
    return output;
  };

  /** The model may ask for anything. What really reaches the server is decided here. */
  const guard = (name: string, input: Record<string, unknown>) => {
    if (name === "preview_order") {
      const { max_total, confirm_over_limit: _ignored, ...rest } = input;
      const limits = [max_total, budget].filter((n): n is number => typeof n === "number");
      return { ...rest, ...(limits.length && { max_total: Math.min(...limits) }), ...(mayAcceptLimit && { confirm_over_limit: true }) };
    }
    // Emptying the cart needs the user's own words. Otherwise the model could silently throw away their food.
    if (name === "add_to_cart" && input.replace_cart && !mayReplaceCart) {
      const { replace_cart: _blocked, ...rest } = input;
      return rest;
    }
    // The id comes from our own record, so the model can neither invent nor mistype it.
    if (name === "place_order") return { confirmation_id: (turn.pending ?? chat.pending)?.confirmationId };
    return input;
  };

  const tools: ToolSet = {
    ask_user: tool({
      description: "Ask the user one short clarifying question and wait for the answer. Only when the request is too unclear to act on.",
      inputSchema: z.object({ question: z.string().max(200), options: z.array(z.string().max(60)).min(2).max(4).describe("Short answers the user can tap") }),
      execute: async () => {
        turn.asked = true;
        return { shown: true };
      },
    }),
  };
  for (const [name, mcpTool] of Object.entries(mcpTools)) {
    tools[name] = {
      ...mcpTool,
      toModelOutput: undefined,
      execute: async (input: Record<string, unknown>, options: unknown) => {
        if (name === "place_order" && !canPlace()) {
          return { error: { code: "NEEDS_USER_YES", message: "The user has not said yes to a preview in their latest message. Nothing was ordered.", hint: "Show a preview and ask." } };
        }
        return callMcp(name, guard(name, input), options);
      },
    } as ToolSet[string];
  }

  /** What code already did this turn, told to the model so it can describe it truthfully. */
  const done: string[] = [];
  const makeAgent = () => new ToolLoopAgent({
    model,
    instructions: buildPrompt({ user, cart, usuals, budget }) + (done.length ? `\n\n# Already done this turn by Twiggy (not by you)\n${done.join("\n")}` : ""),
    tools,
    temperature: 0.2,
    // Gemini thinks before every step by default, which made one order take about 30 seconds.
    // Picking a dish from search results needs little thought. Other providers ignore this.
    providerOptions: { google: { thinkingConfig: { thinkingLevel: config.genieThinking } } },
    maxRetries: 1,
    toolCallConcurrency: 1, // cart changes happen in the order the model wrote them
    stopWhen: [isStepCount(MAX_STEPS), hasToolCall("ask_user")],
    prepareStep: () => {
      const hidden = new Set<string>();
      hidden.add("place_order"); // ordering is done by code after a yes, never by the model
      if (chat.justAsked) hidden.add("ask_user"); // one question, then act
      const activeTools = Object.keys(tools).filter((name) => !hidden.has(name));
      // A fresh preview is the end of the work: now talk to the user. Stops preview loops.
      if (turn.previewed || turn.placed) return { activeTools, toolChoice: "none" as const };
      return { activeTools };
    },
  });

  return createUIMessageStream<GenieMessage>({
    originalMessages: history,
    onError: describeFailure,
    execute: async ({ writer }) => {
      writer.write({ type: "start" });
      /** A tool call made by our code, shown in the chat like any other. */
      const runByCode = async (name: string, input: Record<string, unknown>) => {
        const toolCallId = generateId();
        writer.write({ type: "tool-input-available", toolCallId, toolName: name, input, dynamic: true });
        const output = await callMcp(name, input, { toolCallId, messages: [] });
        writer.write({ type: "tool-output-available", toolCallId, output, dynamic: true });
        return output;
      };
      try {
        // A clear yes to a preview places that exact order. Code does it, so a model can neither skip it nor
        // claim it happened when it did not. (A backup model did exactly that in an eval run.)
        if (mayAcceptLimit) {
          const preview = await runByCode("preview_order", guard("preview_order", {}));
          done.push(`Accepted the over-limit total and made a new preview: ${JSON.stringify({ status: preview.status, error: preview.error })}`);
        }
        if (canPlace()) {
          const order = await runByCode("place_order", guard("place_order", {}));
          done.push(order.error ? `Tried to place the order, but it failed: ${JSON.stringify(order.error)}. Explain this and offer a new preview.` : `Placed the order. Status ${order.status}, total ₹${order.total}. Tell the user in one or two sentences, by that status only.`);
        } else if (saidYes && !chat.pending) {
          done.push("The user said yes, but no preview was waiting for a yes, so NOTHING was ordered or added. Do not say otherwise. Ask what they would like.");
        }

        const result = await makeAgent().stream({ messages: await convertToModelMessages(forModel(history), { ignoreIncompleteToolCalls: true }) });
        let reply = "";
        for await (const chunk of toUIMessageStream({ stream: result.stream, sendStart: false, sendFinish: false, sendReasoning: false, onError: describeFailure })) {
          if ((chunk as { type: string }).type === "text-delta") reply += (chunk as { delta: string }).delta;
          writer.write(chunk as never);
        }

        // A model that only talked must not sound as if it changed anything. Correct it in the chat itself.
        if (turn.toolCalls === 0 && /(order (is|has been|was) placed|placed (your|the) order|i('ve| have) (added|placed|ordered)|added (it |them |this )?to (your|the) cart|(is|are) on (its|the|their) way|order ho gaya|add kar (diya|di))/i.test(reply)) {
          const id = generateId();
          writer.write({ type: "text-start", id });
          writer.write({ type: "text-delta", id, delta: "\n\n(Correction from Twiggy: nothing was added or ordered in this reply. Tell me what you would like and I will show you a preview.)" });
          writer.write({ type: "text-end", id });
        }

        // Promise: whenever the cart changed, the user sees a preview. If the model forgot, code does it.
        if (turn.needsPreview && !turn.asked && !turn.placed && (await viewCart(user)).items.length > 0) {
          const toolCallId = generateId();
          const input = guard("preview_order", {});
          writer.write({ type: "tool-input-available", toolCallId, toolName: "preview_order", input, dynamic: true });
          writer.write({ type: "tool-output-available", toolCallId, output: await callMcp("preview_order", input, { toolCallId, messages: [] }), dynamic: true });
        }

        const usage = await result.totalUsage;
        writer.write({
          type: "finish",
          messageMetadata: {
            model: model.modelId,
            input_tokens: usage.inputTokens ?? 0,
            output_tokens: usage.outputTokens ?? 0,
            tool_calls: turn.toolCalls,
            duration_ms: Date.now() - startedAt,
          },
        });
      } finally {
        await client.close();
      }
    },
    onEnd: async ({ messages }) => {
      await Chat.updateOne(
        { _id: user._id },
        { $set: { messages: messages.slice(-STORED_MESSAGES), pending: turn.pending, justAsked: turn.asked, budget: turn.placed ? null : budget, restrictions } },
        { upsert: true },
      );
    },
  });
}

function describeFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  console.error("Genie failed:", message.slice(0, 500));
  if (/quota|rate.?limit|429|exhausted/i.test(message)) return "Genie has used up its free AI quota for now. Wait a minute and try again. Your cart is safe.";
  return "Genie could not finish that. Your cart is safe, please try again.";
}
