import mongoose from "mongoose";
import { config } from "./config.js";
import { seedCatalog } from "./services/seed.js";

await mongoose.connect(config.mongoUri);
const counts = await seedCatalog();
console.log(`Seeded ${counts.restaurants} restaurants and ${counts.dishes} dishes.`);
await mongoose.disconnect();
