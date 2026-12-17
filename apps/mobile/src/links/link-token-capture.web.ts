import { linkTokens, startLinkTokenCapture } from "./link-token";

// Boot file (plan 0014): imported by src/entry.ts before the router, so the link token leaves the
// URL before the router reads it. Only imports ./link-token (entry.test.ts checks it).
startLinkTokenCapture(window, linkTokens);
