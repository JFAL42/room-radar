import fs from "node:fs";
import path from "node:path";
import { log } from "crawlee";
import { ANCHOR_HUBS } from "./config.js";
import { store } from "./store.js";
import { runScrapeCycle, getScraperStatus } from "./scraper.js";
import { sendAlertEmails } from "./notifier.js";

log.setLevel(log.LEVELS.OFF);

async function main() {
  const beforeMap = new Map(
    store.getListings().map((item) => [item.id, item.priceEur])
  );

  console.log("[Sync] Running scrape cycle...");
  await runScrapeCycle();

  const currentListings = store.getListings();

  const alertCandidates = [];
  for (const item of currentListings) {
    if (!beforeMap.has(item.id)) {
      alertCandidates.push({ ...item, _alertReason: "new" });
    } else {
      const oldPrice = beforeMap.get(item.id);
      if (oldPrice && item.priceEur <= oldPrice - 15) {
        alertCandidates.push({ ...item, _alertReason: "price_drop" });
      }
    }
  }

  console.log(
    `[Sync] Pool: ${currentListings.length} total (${alertCandidates.length} new/price-dropped since last snapshot)`
  );

  const payload = {
    hubs: ANCHOR_HUBS,
    status: getScraperStatus(),
    listings: currentListings
  };

  const outFile = path.resolve("public", "listings-feed.json");
  fs.writeFileSync(outFile, JSON.stringify(payload));
  console.log(`[Sync] Wrote ${payload.listings.length} listings to public/listings-feed.json`);

  if (process.argv.includes("--test-email")) {
    const sample = [...currentListings]
      .sort((a, b) => new Date(b.firstSeenAt) - new Date(a.firstSeenAt))
      .slice(0, 15)
      .map((x) => ({ ...x, _alertReason: "new" }));
    await sendAlertEmails(sample, { forceTest: true });
  } else {
    await sendAlertEmails(alertCandidates);
  }

  process.exit(0);
}

main().catch((err) => {
  console.error("[Sync] Fatal error:", err);
  process.exit(1);
});