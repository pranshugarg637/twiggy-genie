import { simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import mongoose from "mongoose";
import { connectDb } from "../server/lib/db.js";
import { User, type UserDoc } from "../server/models/user.js";
import { createEvalUser, type ProfileInput } from "../server/services/accounts.js";

export async function openTestDb() {
  await connectDb();
  if (mongoose.connection.name !== "twiggy_test") throw new Error("Tests must run on the twiggy_test database");
}
export const closeTestDb = () => mongoose.disconnect();

export const newUser = async (profile: ProfileInput = {}) => (await createEvalUser({ diet: "nonveg", city: "Bengaluru", ...profile })).user;
export const reload = async (user: UserDoc) => (await User.findById(user._id).lean()) as UserDoc;

type Step = { tool: string; input?: Record<string, unknown> } | { say: string };

/** A fake model that follows a script, so agent rules can be tested without an API key. */
export function scriptedModel(steps: Step[]) {
  const offered: string[][] = [];
  let index = 0;
  const model = new MockLanguageModelV4({
    doStream: async (options) => {
      offered.push(options.toolChoice?.type === "none" ? [] : (options.tools ?? []).map((t) => t.name));
      const step = steps[index++] ?? { say: "Done." };
      const usage = { inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 5, text: 5, reasoning: undefined } };
      const chunks =
        "say" in step
          ? [{ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: step.say }, { type: "text-end", id: "t" }, { type: "finish", finishReason: { unified: "stop", raw: undefined }, usage }]
          : [{ type: "tool-call", toolCallId: `call-${index}-${Math.random()}`, toolName: step.tool, input: JSON.stringify(step.input ?? {}) }, { type: "finish", finishReason: { unified: "tool-calls", raw: undefined }, usage }];
      return { stream: simulateReadableStream({ chunks: chunks as never[] }) };
    },
  });
  /** Tool names the model was shown at each step. */
  return { model, offered };
}
