import { getActiveProviders } from "./providers/index.js";
import { store } from "./store.js";
import { CONFIG } from "./config.js";

let lastRunStatus = { lastRunAt: null, running: false, summary: "Idle" };

export function getScraperStatus() {
  return lastRunStatus;
}

export async function runScrapeCycle() {
  if (lastRunStatus.running) return lastRunStatus;
  lastRunStatus.running = true;

  const providers = getActiveProviders();
  let totalAdded = 0;
  let totalPriceDrops = 0;
  const BATCH_SIZE = 3;

  for (let i = 0; i < providers.length; i += BATCH_SIZE) {
    const batch = providers.slice(i, i + BATCH_SIZE);
    const settled = await Promise.allSettled(batch.map((p) => p.scrape()));

    settled.forEach((res, idx) => {
      const providerName = batch[idx].name;
      if (res.status === "fulfilled" && Array.isArray(res.value)) {
        const stats = store.upsertListings(res.value);
        totalAdded += stats.added;
        totalPriceDrops += stats.priceDrops;
      } else if (res.status === "rejected") {
        console.error(`[Scraper Error] ${providerName}:`, res.reason?.message || res.reason);
      }
    });
  }

  lastRunStatus = {
    lastRunAt: new Date().toISOString(),
    running: false,
    summary: `+${totalAdded} new, ${totalPriceDrops} price drops`
  };
  return lastRunStatus;
}

export function startBackgroundLoop() {
  runScrapeCycle();
  const baseMs = CONFIG.POLL_INTERVAL_MINUTES * 60 * 1000;

  const scheduleNext = () => {
    const jitterMs = Math.floor(Math.random() * 25000);
    setTimeout(async () => {
      await runScrapeCycle();
      scheduleNext();
    }, baseMs + jitterMs);
  };

  scheduleNext();
}