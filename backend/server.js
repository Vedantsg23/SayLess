// backend/server.js
// Serves the app and rewrites gloss into sentences, keeping the API key private.

import "dotenv/config";
import { createApp } from "./app.js";
import { readConfig } from "./config.js";

const port = Number(process.env.PORT) || 3001;

createApp(readConfig(process.env)).listen(port, (error) => {
  if (error) throw error;
  console.log(`SayLess is running at http://localhost:${port}`);
});
