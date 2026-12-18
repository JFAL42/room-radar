import fs from "node:fs";
import path from "node:path";

const CACHE_FILE = path.resolve("data", "geocache.json");
let memCache = null;

function loadCache() {
  if (memCache) return memCache;
  try {
    if (fs.existsSync(CACHE_FILE)) {
      memCache = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8"));
      return memCache;
    }
  } catch {
    // ignore corrupt cache and start fresh
  }
  memCache = {};
  return memCache;
}

function saveCache() {
  if (!memCache) return;
  const dir = path.dirname(CACHE_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(memCache, null, 2));
}

export async function resolveDutchLocation({ street = "", postcode = "", city = "" }) {
  const cleanPc = (postcode || "").replace(/\s+/g, "").toUpperCase();
  const cleanStreet = (street || "")
    .replace(/^(kamer|studio|appartement|apartment|room|woning|huis)\s+(in|op|aan)?\s*/i, "")
    .trim();
  const cleanCity = (city || "").trim();

  const queryParts = [cleanStreet, cleanPc, cleanCity].filter(Boolean);
  if (!queryParts.length) return { lat: null, lon: null, postcode: cleanPc || null };

  const cacheKey = queryParts.join("|").toLowerCase();
  const cache = loadCache();
  if (cache[cacheKey]) return cache[cacheKey];

  const q = encodeURIComponent(queryParts.join(" "));
  const url = `https://api.pdok.nl/bzk/locatieserver/search/v3_1/free?q=${q}&rows=1&fq=type:(adres OR postcode OR weg OR woonplaats)&fl=centroide_ll,postcode,woonplaatsnaam`;

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "RoomRadar-Local/2.0" }
    });
    if (!res.ok) throw new Error(`PDOK HTTP ${res.status}`);
    const data = await res.json();
    const doc = data?.response?.docs?.[0];

    const match = doc?.centroide_ll?.match(/POINT\(([-\d.]+)\s+([-\d.]+)\)/);
    if (match) {
      const result = {
        lon: Number(Number(match[1]).toFixed(5)),
        lat: Number(Number(match[2]).toFixed(5)),
        postcode: cleanPc || (doc.postcode ? doc.postcode.slice(0, 4) : null)
      };
      cache[cacheKey] = result;
      saveCache();
      return result;
    }
  } catch (err) {
    console.warn(`[Geocoder] Lookup failed for "${queryParts.join(" ")}":`, err.message);
  }

  return { lat: null, lon: null, postcode: cleanPc || null };
}