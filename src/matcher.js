import { ANCHOR_HUBS } from "./config.js";

export function haversineKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

export function matchListingsForProfile(listings, profile) {
  const hub = ANCHOR_HUBS[profile.hub] || ANCHOR_HUBS.rotterdam_centraal;
  const hidden = new Set(profile.hiddenIds || []);

  return listings
    .map((item) => {
      const distanceKm = haversineKm(hub.lat, hub.lon, item.lat, item.lon);
      return { ...item, distanceKm, isHidden: hidden.has(item.id) };
    })
    .filter((item) => {
      if (item.priceEur > profile.maxPrice) return false;
      if (item.sizeM2 && item.sizeM2 < profile.minSizeM2) return false;
      if (item.distanceKm !== null && item.distanceKm > profile.maxRadiusKm) {
        return false;
      }
      if (
        Array.isArray(profile.roomTypes) &&
        profile.roomTypes.length > 0 &&
        !profile.roomTypes.includes(item.type)
      ) {
        return false;
      }
      if (profile.requireBrp && item.allowsBrp === false) return false;
      if (profile.excludeFemaleOnly && item.femaleOnly === true) return false;
      return true;
    });
}