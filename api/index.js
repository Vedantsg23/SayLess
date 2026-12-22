// api/index.js
// The same Express app as a Vercel function. Vercel serves the page itself.

import { createApp } from "../backend/app.js";
import { readConfig } from "../backend/config.js";

// One proxy sits in front of the function, so rate limits use the visitor's address.
export default createApp(readConfig({ TRUST_PROXY: "1", ...process.env }));
