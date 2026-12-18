import fs from "node:fs";
import path from "node:path";
import { log } from "crawlee";
import { ANCHOR_HUBS } from "./config.js";
import { store } from "./store.js";
import { runScrapeCycle, getScraperStatus } from "./scraper.js";

log.setLevel(log.LEVELS.OFF);

async function main() {
  console.log("[Sync] Running scrape cycle...");
  await runScrapeCycle();

  const payload = {
    hubs: ANCHOR_HUBS,
    status: getScraperStatus(),
    listings: store.getListings()
  };

  const outFile = path.resolve("public", "listings-feed.json");
  fs.writeFileSync(outFile, JSON.stringify(payload));
  console.log(`[Sync] Wrote ${payload.listings.length} listings to public/listings-feed.json`);
  process.exit(0);
}

main().catch((err) => {
  console.error("[Sync] Fatal error:", err);
  process.exit(1);
});