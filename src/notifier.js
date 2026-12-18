import { ANCHOR_HUBS } from "./config.js";

const ALL_SOURCES = ["Stadswonen", "Pararius", "RoomPlaza", "Kamernet", "Huurwoningen.nl"];
const FREE_REPLY_SOURCES = new Set(["Stadswonen", "Pararius", "RoomPlaza"]);

const DEFAULT_RULE = {
  hub: "rotterdam_centraal",
  maxRadiusKm: 8,
  maxPrice: 750,
  minSizeM2: 11,
  roomTypes: ["room", "studio"],
  sources: ALL_SOURCES,
  contractMode: "all",
  furnishingMode: "all",
  freePortalsOnly: false,
  normalizeExcl: true,
  requireBrp: true,
  excludeFemaleOnly: false
};

function haversineKm(lat1, lon1, lat2, lon2) {
  if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

function resolveContract(item) {
  if (item.contract && item.contract !== "unknown") return item.contract;
  if (item.source === "Stadswonen") return "campus";
  const t = (item.title || "").toLowerCase();
  if (/\b(tijdelijk|temporary|short[\s-]?stay|onderhuur|sublet)\b/.test(t)) return "temporary";
  if (/\b(onbepaalde tijd|indefinite)\b/.test(t)) return "indefinite";
  return "unknown";
}

function resolveFurnishing(item) {
  if (item.furnishing && item.furnishing !== "unknown") return item.furnishing;
  const t = (item.title || "").toLowerCase();
  if (/\b(gemeubileerd|furnished)\b/.test(t) && !/\b(ongemeubileerd|unfurnished)\b/.test(t)) return "furnished";
  if (/\b(gestoffeerd|upholstered)\b/.test(t)) return "upholstered";
  if (/\b(kaal|shell)\b/.test(t)) return "shell";
  return "unknown";
}

// Accepts either a "Copy My Filter Link" URL (#prefs=...) OR raw JSON fields
function normalizeSubscriberRule(sub) {
  let decodedFromLink = {};
  if (typeof sub.filterLink === "string" && sub.filterLink.includes("#prefs=")) {
    try {
      const b64 = sub.filterLink.split("#prefs=")[1].trim();
      decodedFromLink = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
    } catch {
      console.warn(`[Alerts] Could not decode filterLink for ${sub.name || "subscriber"}`);
    }
  }
  return { ...DEFAULT_RULE, ...decodedFromLink, ...(sub.prefs || {}), ...sub };
}

export function evaluateListingForRule(item, rawSub) {
  const prefs = normalizeSubscriberRule(rawSub);
  const hub = ANCHOR_HUBS[prefs.hub] || Object.values(ANCHOR_HUBS)[0];
  const distanceKm = hub ? haversineKm(hub.lat, hub.lon, item.lat, item.lon) : null;
  const effectivePrice = !item.inclusive && prefs.normalizeExcl ? item.priceEur + 125 : item.priceEur;
  const contract = resolveContract(item);
  const furnishing = resolveFurnishing(item);

  if (effectivePrice > prefs.maxPrice) return null;
  if (item.sizeM2 && item.sizeM2 < prefs.minSizeM2) return null;
  if (distanceKm !== null && distanceKm > prefs.maxRadiusKm) return null;
  if (Array.isArray(prefs.roomTypes) && prefs.roomTypes.length && !prefs.roomTypes.includes(item.type)) return null;
  if (Array.isArray(prefs.sources) && prefs.sources.length && !prefs.sources.includes(item.source)) return null;
  if (prefs.freePortalsOnly && !FREE_REPLY_SOURCES.has(item.source)) return null;
  if (prefs.requireBrp && item.allowsBrp === false) return null;
  if (prefs.excludeFemaleOnly && item.femaleOnly === true) return null;

  if (prefs.contractMode === "no_temp" && contract === "temporary") return null;
  if (prefs.contractMode === "long_term_only" && contract !== "indefinite" && contract !== "campus") return null;
  if (prefs.contractMode === "indefinite_only" && contract !== "indefinite") return null;

  if (prefs.furnishingMode === "furnished" && furnishing !== "furnished") return null;
  if (prefs.furnishingMode === "furnished_or_upholstered" && furnishing !== "furnished" && furnishing !== "upholstered") return null;
  if (prefs.furnishingMode === "no_shell" && furnishing === "shell") return null;

  return { ...item, distanceKm, effectivePrice, contract, furnishing, hubLabel: hub ? hub.label : "anchor" };
}

async function sendViaAppsScript({ webhookUrl, token, to, subject, html }) {
  const res = await fetch(webhookUrl.trim(), {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    redirect: "follow",
    body: JSON.stringify({
      token: token.trim(),
      to: to.trim(),
      subject,
      html
    })
  });

  const reply = (await res.text().catch(() => "")).trim();
  if (!res.ok || reply === "Unauthorized") {
    throw new Error(`Apps Script response (${res.status}): ${reply || "Request failed"}`);
  }
}

export async function sendAlertEmails(newOrDroppedListings, { forceTest = false } = {}) {
  const { APPS_SCRIPT_WEBHOOK_URL, APPS_SCRIPT_TOKEN, ALERT_SUBSCRIBERS } = process.env;

  if (!APPS_SCRIPT_WEBHOOK_URL || !APPS_SCRIPT_TOKEN || !ALERT_SUBSCRIBERS) {
    console.log("[Alerts] Apps Script secrets not configured; skipping email dispatch.");
    return;
  }

  if (!newOrDroppedListings.length && !forceTest) {
    console.log("[Alerts] 0 brand-new listings this cycle; no emails sent.");
    return;
  }

  let subscribers = [];
  try {
    subscribers = JSON.parse(ALERT_SUBSCRIBERS);
    if (!Array.isArray(subscribers)) throw new Error("Root value must be a JSON array");
  } catch (err) {
    console.error(`[Alerts] Invalid ALERT_SUBSCRIBERS JSON: ${err.message}`);
    return;
  }

  for (const sub of subscribers) {
    if (!sub || !sub.email) continue;
    const label = sub.name || "subscriber";

    const matches = newOrDroppedListings
      .map((item) => evaluateListingForRule(item, sub))
      .filter(Boolean)
      .sort((a, b) => a.effectivePrice - b.effectivePrice);

    if (!matches.length) continue;

    const hubLabel = matches[0].hubLabel;
    const cardsHtml = matches
      .map((m) => {
        const priceNote = m.inclusive
          ? "incl. G/W/E"
          : `excl. (~€${m.effectivePrice} est.)`;
        const dropNote = m._alertReason === "price_drop" && m.previousPrice
          ? ` · <strong style="color:#1d3b2a;">↓ dropped from €${m.previousPrice}</strong>`
          : "";
        const badges = [
          m.contract !== "unknown" ? m.contract : null,
          m.furnishing !== "unknown" ? m.furnishing : null
        ]
          .filter(Boolean)
          .join(" · ");

        return `
          <div style="padding:12px 14px;border:1px solid #e4e4de;border-radius:6px;margin-bottom:10px;background:#ffffff;">
            <div style="font-size:15px;font-weight:600;color:#161615;">
              €${m.priceEur}/mo <span style="font-weight:400;font-size:12px;color:#6b6b63;">(${priceNote}${dropNote})</span>
            </div>
            <div style="margin-top:4px;font-size:14px;">
              <a href="${m.url}" style="color:#1d3b2a;font-weight:600;text-decoration:none;">${m.title} ↗</a>
            </div>
            <div style="margin-top:4px;font-size:12px;color:#6b6b63;">
              ${m.city} ${m.postcode || ""} · ${m.sizeM2 ? m.sizeM2 + " m²" : "— m²"} · ${m.type}${
                m.distanceKm !== null ? " · " + m.distanceKm + " km from " + hubLabel : ""
              } · ${m.source}${badges ? " · " + badges : ""}
            </div>
          </div>`;
      })
      .join("");

    const dashboardUrl = sub.filterLink && sub.filterLink.startsWith("http")
      ? sub.filterLink
      : "https://jfal42.github.io/room-radar/";

    const subject = `Room Radar: ${matches.length} new ${matches.length === 1 ? "match" : "matches"} near ${hubLabel}`;
    const html = `
      <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;max-width:560px;color:#161615;background:#f6f6f3;padding:20px;border-radius:8px;">
        <h2 style="margin:0 0 6px;font-size:17px;">Room Radar spotted ${matches.length} new ${
          matches.length === 1 ? "listing" : "listings"
        }</h2>
        <p style="margin:0 0 16px;font-size:13px;color:#6b6b63;">Matching your saved requirements near ${hubLabel}:</p>
        ${cardsHtml}
        <p style="margin:16px 0 0;font-size:12.5px;">
          <a href="${dashboardUrl}" style="color:#161615;font-weight:600;">Open Room Radar with your filters ↗</a>
        </p>
      </div>`;

    try {
      await sendViaAppsScript({
        webhookUrl: APPS_SCRIPT_WEBHOOK_URL,
        token: APPS_SCRIPT_TOKEN,
        to: sub.email,
        subject,
        html
      });
      console.log(`[Alerts] Emailed ${matches.length} match(es) to ${label}`);
    } catch (err) {
      console.error(`[Alerts] Failed sending email to ${label}: ${err.message}`);
    }
  }
}