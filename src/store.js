import fs from "node:fs";
import path from "node:path";

const DATA_DIR = path.resolve("data");
const PROFILES_FILE = path.join(DATA_DIR, "profiles.json");
const LISTINGS_FILE = path.join(DATA_DIR, "listings.json");

const DEFAULT_PROFILES = [
  {
    id: "friend-1",
    name: "Friend 1 (Delft)",
    hub: "tu_delft",
    maxRadiusKm: 6,
    maxPrice: 650,
    minSizeM2: 11,
    roomTypes: ["room", "studio"],
    requireBrp: true,
    excludeFemaleOnly: false,
    hiddenIds: []
  },
  {
    id: "friend-2",
    name: "Friend 2 (Rotterdam)",
    hub: "rotterdam_centraal",
    maxRadiusKm: 8,
    maxPrice: 800,
    minSizeM2: 14,
    roomTypes: ["room", "studio", "apartment"],
    requireBrp: true,
    excludeFemaleOnly: true,
    hiddenIds: []
  }
];

function ensureFiles() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(PROFILES_FILE)) {
    fs.writeFileSync(PROFILES_FILE, JSON.stringify(DEFAULT_PROFILES, null, 2));
  }
  if (!fs.existsSync(LISTINGS_FILE)) {
    fs.writeFileSync(LISTINGS_FILE, JSON.stringify([], null, 2));
  }
}

export const store = {
  getProfiles() {
    ensureFiles();
    return JSON.parse(fs.readFileSync(PROFILES_FILE, "utf8"));
  },

  saveProfile(profile) {
    const profiles = this.getProfiles();
    const idx = profiles.findIndex((p) => p.id === profile.id);
    if (idx >= 0) {
      profiles[idx] = { ...profiles[idx], ...profile };
    } else {
      profiles.push({
        ...profile,
        id: profile.id || `friend-${Date.now()}`,
        hiddenIds: []
      });
    }
    fs.writeFileSync(PROFILES_FILE, JSON.stringify(profiles, null, 2));
    return profiles;
  },

  deleteProfile(id) {
    const filtered = this.getProfiles().filter((p) => p.id !== id);
    fs.writeFileSync(PROFILES_FILE, JSON.stringify(filtered, null, 2));
    return filtered;
  },

  toggleHideListing(profileId, listingId) {
    const profiles = this.getProfiles();
    const profile = profiles.find((p) => p.id === profileId);
    if (!profile) return profiles;
    profile.hiddenIds = profile.hiddenIds || [];
    if (profile.hiddenIds.includes(listingId)) {
      profile.hiddenIds = profile.hiddenIds.filter((id) => id !== listingId);
    } else {
      profile.hiddenIds.push(listingId);
    }
    fs.writeFileSync(PROFILES_FILE, JSON.stringify(profiles, null, 2));
    return profiles;
  },

  getListings() {
    ensureFiles();
    return JSON.parse(fs.readFileSync(LISTINGS_FILE, "utf8"));
  },

  upsertListings(incoming) {
    const existing = this.getListings();
    const byId = new Map(existing.map((item) => [item.id, item]));
    let added = 0;
    let priceDrops = 0;

    for (const item of incoming) {
      const prev = byId.get(item.id);
      if (!prev) {
        byId.set(item.id, {
          ...item,
          firstSeenAt: new Date().toISOString(),
          previousPrice: null
        });
        added++;
      } else if (item.priceEur < prev.priceEur) {
        byId.set(item.id, {
          ...prev,
          ...item,
          previousPrice: prev.priceEur,
          priceDroppedAt: new Date().toISOString()
        });
        priceDrops++;
      }
    }

    const merged = Array.from(byId.values()).sort(
      (a, b) => new Date(b.firstSeenAt) - new Date(a.firstSeenAt)
    );
    fs.writeFileSync(LISTINGS_FILE, JSON.stringify(merged, null, 2));
    return { added, priceDrops, total: merged.length };
  }
};