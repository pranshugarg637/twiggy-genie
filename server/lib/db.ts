import dns from "node:dns";
import mongoose from "mongoose";
import { config } from "../config.js";
import { AppError } from "./errors.js";
import { seedCatalog } from "../services/seed.js";
import { Restaurant } from "../models/catalog.js";

let ready: Promise<void> | null = null;

const open = () => mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 10_000, ...(config.mongoDb && { dbName: config.mongoDb }) });
const isDnsProblem = (error: unknown) => /querySrv|queryTxt/.test(String(error));

/** Says what is wrong in words, instead of a driver error. */
function explain(error: unknown): AppError {
  const text = String(error);
  let fix = "Check MONGODB_URI in .env and your internet connection.";
  if (/bad auth|authentication failed/i.test(text)) fix = "The database user name or password in MONGODB_URI is wrong. Check it in Atlas under Database Access.";
  else if (isDnsProblem(error)) fix = "The database address was not found. Check the part after @ in MONGODB_URI, or try another network such as a phone hotspot.";
  else if (/whitelist|ServerSelection|timed out|ECONNREFUSED/i.test(text)) fix = "The database did not answer. In Atlas, open Network Access and allow access from anywhere, then wait a minute.";
  console.error(`Database problem: ${fix}\n  (${text.slice(0, 300)})`);
  // Visitors of the live site do not need to know our setup.
  return new AppError("DATABASE_DOWN", config.isProduction ? "Twiggy cannot reach its database. Try again in a minute." : fix, 503);
}

/** Connects once and reuses the connection. Fills an empty database with the dataset. */
export function connectDb(): Promise<void> {
  ready ??= (async () => {
    mongoose.set("strictQuery", true);
    try {
      await open();
    } catch (error) {
      if (!isDnsProblem(error)) throw error;
      // Some home and college networks cannot look up mongodb+srv addresses. Ask public DNS servers instead.
      dns.setServers(["8.8.8.8", "1.1.1.1"]);
      await open();
    }
    if ((await Restaurant.estimatedDocumentCount()) === 0) {
      console.log("Loading the dataset for the first time. This can take a minute.");
      await seedCatalog();
    }
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
  })().catch(async (error) => {
    ready = null; // let the next request try again
    await mongoose.disconnect().catch(() => {});
    throw explain(error);
  });
  return ready;
}
