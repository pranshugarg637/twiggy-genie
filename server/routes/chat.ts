import { pipeUIMessageStreamToResponse } from "ai";
import { Router } from "express";
import { z } from "zod";
import { runGenie } from "../genie/agent.js";
import { availableModels } from "../genie/models.js";
import { Chat } from "../models/chat.js";
import { requireUser } from "./auth.js";

export const chatRoutes = Router();
chatRoutes.use(requireUser);

chatRoutes.get("/", async (req, res) => {
  const chat = await Chat.findById(req.user!._id).lean();
  res.json({ messages: chat?.messages ?? [], models: availableModels() });
});

/** The browser sends only the new text. The history lives here, so nobody can forge an earlier reply. */
chatRoutes.post("/", async (req, res) => {
  const { text } = z.object({ text: z.string().trim().min(1).max(1000) }).parse(req.body);
  const stream = await runGenie(req.user!, text);
  pipeUIMessageStreamToResponse({ response: res, stream, headers: { "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
});

chatRoutes.delete("/", async (req, res) => {
  await Chat.deleteOne({ _id: req.user!._id });
  res.status(204).end();
});
