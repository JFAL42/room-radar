import { log } from "crawlee";
log.setLevel(log.LEVELS.OFF);
import express from "express";
import path from "node:path";
import { CONFIG, ANCHOR_HUBS } from "./config.js";
import { store } from "./store.js";
import { matchListingsForProfile } from "./matcher.js";
import { runScrapeCycle, startBackgroundLoop, getScraperStatus } from "./scraper.js";

const app = express();
app.use(express.json());
app.use(express.static(path.resolve("public")));

app.get("/api/meta", (_req, res) => {
  res.json({ hubs: ANCHOR_HUBS, status: getScraperStatus() });
});

app.get("/api/listings", (_req, res) => {
  res.json({
    hubs: ANCHOR_HUBS,
    status: getScraperStatus(),
    listings: store.getListings()
  });
});

app.get("/api/profiles", (_req, res) => {
  res.json(store.getProfiles());
});

app.post("/api/profiles", (req, res) => {
  const updated = store.saveProfile(req.body);
  res.json(updated);
});

app.delete("/api/profiles/:id", (req, res) => {
  const updated = store.deleteProfile(req.params.id);
  res.json(updated);
});

app.post("/api/profiles/:id/hide", (req, res) => {
  const { listingId } = req.body;
  const updated = store.toggleHideListing(req.params.id, listingId);
  res.json(updated);
});

app.get("/api/feed/:profileId", (req, res) => {
  const profile = store.getProfiles().find((p) => p.id === req.params.profileId);
  if (!profile) return res.status(404).json({ error: "Profile not found" });

  const allListings = store.getListings();
  const matched = matchListingsForProfile(allListings, profile);
  res.json({ profile, matched, totalScraped: allListings.length });
});

app.post("/api/scrape-now", async (_req, res) => {
  const status = await runScrapeCycle();
  res.json(status);
});

app.listen(CONFIG.PORT, () => {
  console.log(`Room Radar (RR) running -> http://localhost:${CONFIG.PORT}`);
  startBackgroundLoop();
});