import { config } from "./config.js";
import { createApp } from "./app.js";
import { connectDb } from "./lib/db.js";
import { availableModels } from "./genie/models.js";

// Start listening first. If the database is not reachable, the web page can say why, and each request tries again.
createApp().listen(config.port, (error) => {
  if (error) {
    console.error(`Could not start on port ${config.port}: ${error.message}. Is Twiggy already running in another terminal?`);
    process.exit(1);
  }
  console.log(`Server started on port ${config.port}. Connecting to the database...`);
  if (availableModels().length === 0) console.warn("Genie has no AI key. Add GOOGLE_GENERATIVE_AI_API_KEY to .env. Everything else works.");
  connectDb()
    .then(() => {
      console.log(`Database connected. Twiggy is running on http://localhost:${config.port}`);
      console.log(`MCP endpoint: http://localhost:${config.port}/mcp`);
    })
    .catch(() => {}); // already explained in the log
});
