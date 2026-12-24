import { existsSync } from "node:fs";
import path from "node:path";
import { requireBearerAuth } from "@modelcontextprotocol/express";
import { toNodeHandler } from "@modelcontextprotocol/node";
import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import { ZodError } from "zod";
import { config } from "./config.js";
import { connectDb } from "./lib/db.js";
import { AppError } from "./lib/errors.js";
import { mcpHandler, tokenVerifier } from "./mcp/server.js";
import { availableModels } from "./genie/models.js";
import { authRoutes } from "./routes/auth.js";
import { chatRoutes } from "./routes/chat.js";
import { commerceRoutes } from "./routes/commerce.js";

const limit = (perMinute: number) =>
  rateLimit({ windowMs: 60_000, limit: perMinute, standardHeaders: true, legacyHeaders: false, message: { error: { code: "SLOW_DOWN", message: "Too many requests. Wait a minute and try again." } } });

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(helmet());
  app.use(express.json({ limit: "200kb" }));
  app.use(cookieParser());

  app.use(["/api", "/mcp"], async (_req, _res, next) => {
    await connectDb();
    next();
  });

  app.get("/api/health", (_req, res) => void res.json({ ok: true, genie_models: availableModels() }));

  // ── MCP: bearer token only, no cookies, so any origin may call it ──
  const mcp = toNodeHandler(mcpHandler);
  app.use("/mcp", cors({ origin: "*", exposedHeaders: ["WWW-Authenticate", "Mcp-Session-Id", "Mcp-Protocol-Version"] }));
  app.all("/mcp", requireBearerAuth({ verifier: tokenVerifier }), (req, res) => void mcp(req, res, req.body));

  // ── Web app and commerce API ──
  app.use(["/api/auth/login", "/api/auth/signup"], limit(20));
  app.use("/api/eval/token", limit(240));
  app.use("/api/chat", limit(60), chatRoutes);
  app.use("/api", authRoutes);
  app.use("/api", commerceRoutes);
  app.use("/api", () => {
    throw new AppError("NOT_FOUND", "There is no such endpoint.", 404);
  });

  // ── The built React app, served from the same address ──
  const clientDir = path.join(config.rootDir, "dist/client");
  if (existsSync(clientDir)) {
    app.use(express.static(clientDir, { maxAge: "1h", index: false }));
    app.get("/{*path}", (_req, res) => res.sendFile(path.join(clientDir, "index.html")));
  }

  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    if (error instanceof AppError) return void res.status(error.status).json({ error });
    if (error instanceof ZodError) {
      const [issue] = error.issues;
      return void res.status(400).json({ error: { code: "INVALID_INPUT", message: `${issue?.path.join(".") || "Request"}: ${issue?.message}` } });
    }
    const status = (error as { status?: number }).status;
    if (status && status < 500) return void res.status(status).json({ error: { code: "BAD_REQUEST", message: "The request could not be read." } });
    console.error(error);
    res.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Something went wrong on our side." } });
  });

  return app;
}
