import { ANCHOR_HUBS } from "./config.js";

const ALL_SOURCES = ["Stadswonen", "Pararius", "RoomPlaza", "Kamernet", "Huurwoningen.nl"];
const FREE_REPLY_SOURCES = new Set(["Stadswonen", "Pararius", "RoomPlaza"]);
const MAX_CARDS_PER_EMAIL = 4;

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

function normalizeSubscriberRule(sub) {
  let decodedFromLink = {};
  if (typeof sub.filterLink === "string" && sub.filterLink.includes("#prefs=")) {
    try {
      const b64 = sub.filterLink.split("#prefs=")[1].trim();
      decodedFromLink = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
    } catch {
      console.warn(`[Alerts] Could not decode filterLink for ${sub.email}`);
    }
  }
  return { ...DEFAULT_RULE, ...decodedFromLink, ...(sub.prefs || {}), ...sub };
}

function computeDealScore(item, prefs) {
  let score = 0;
  // Lower budget usage = higher score
  const budgetRatio = item.effectivePrice / Math.max(prefs.maxPrice, 300);
  score += Math.round((1 - budgetRatio) * 55);

  // Price per m² bonus
  if (item.sizeM2 && item.sizeM2 > 0) {
    const eurPerM2 = item.effectivePrice / item.sizeM2;
    if (eurPerM2 <= 26) score += 25;
    else if (eurPerM2 <= 34) score += 12;
  }

  // Proximity bonus
  if (item.distanceKm !== null) {
    score += Math.max(0, Math.round((prefs.maxRadiusKm - item.distanceKm) * 2.5));
  }

  // Free portal & price-drop bonus
  if (FREE_REPLY_SOURCES.has(item.source)) score += 10;
  if (item._alertReason === "price_drop") score += 20;

  const isGreatDeal =
    budgetRatio <= 0.85 ||
    (item.sizeM2 && item.effectivePrice / item.sizeM2 <= 26) ||
    (item._alertReason === "price_drop" && item.previousPrice && item.previousPrice - item.priceEur >= 25);

  return { score, isGreatDeal };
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

  const enriched = {
    ...item,
    distanceKm,
    effectivePrice,
    contract,
    furnishing,
    hubLabel: hub ? hub.label : "your hub"
  };
  const { score, isGreatDeal } = computeDealScore(enriched, prefs);
  return { ...enriched, dealScore: score, isGreatDeal, maxPricePref: prefs.maxPrice };
}

async function fetchRemoteSubscribers(webhookUrl, token) {
  const res = await fetch(webhookUrl.trim(), {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    redirect: "follow",
    body: JSON.stringify({ action: "list_subscribers", token: token.trim() })
  });
  const text = (await res.text()).trim();
  const parsed = JSON.parse(text);
  if (parsed && parsed.ok && Array.isArray(parsed.subscribers)) {
    return parsed.subscribers;
  }
  return [];
}

async function sendViaAppsScript({ webhookUrl, token, to, subject, html, urgent, forceTest }) {
  const res = await fetch(webhookUrl.trim(), {
    method: "POST",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    redirect: "follow",
    body: JSON.stringify({
      action: "send_digest",
      token: token.trim(),
      to: to.trim(),
      subject,
      html,
      urgent,
      forceTest
    })
  });

  const reply = (await res.text().catch(() => "")).trim();
  if (reply === "SKIPPED_DAILY_CAP") return "skipped_cap";
  if (!res.ok || reply !== "OK") {
    throw new Error(`Apps Script (${res.status}): ${reply.slice(0, 180) || "Empty response"}`);
  }
  return "sent";
}

function buildAppealEmailHtml({ matches, totalMatchCount, hubLabel, dashboardUrl, unsubUrl }) {
  const cardsHtml = matches
    .map((m) => {
      const priceSub = m.inclusive ? "incl. utilities" : `excl. · ~€${m.effectivePrice} all-in`;
      const perM2 = m.sizeM2 ? `€${Math.round(m.effectivePrice / m.sizeM2)}/m²` : null;

      let badgeHtml = "";
      if (m._alertReason === "price_drop" && m.previousPrice) {
        badgeHtml = `<span style="display:inline-block;background:#e6f4ea;color:#137333;font-size:11px;font-weight:700;padding:2px 7px;border-radius:4px;margin-left:6px;">↓ Price drop (was €${m.previousPrice})</span>`;
      } else if (m.isGreatDeal) {
        badgeHtml = `<span style="display:inline-block;background:#e8f0eb;color:#1d3b2a;font-size:11px;font-weight:700;padding:2px 7px;border-radius:4px;margin-left:6px;">★ Strong deal</span>`;
      }

      const metaParts = [
        `${m.city}${m.postcode ? " " + m.postcode : ""}`,
        m.sizeM2 ? `${m.sizeM2} m²` : null,
        perM2,
        m.type,
        m.distanceKm !== null ? `${m.distanceKm} km from ${hubLabel}` : null,
        m.source,
        m.furnishing !== "unknown" ? m.furnishing : null
      ].filter(Boolean);

      return `
        <div style="padding:15px 16px;border:1px solid #e5e5df;border-radius:9px;margin-bottom:11px;background:#ffffff;">
          <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:6px;">
            <div style="font-size:17px;font-weight:700;color:#161615;">
              €${m.priceEur}<span style="font-size:12.5px;font-weight:400;color:#6b6b63;">/mo · ${priceSub}</span>
              ${badgeHtml}
            </div>
          </div>
          <div style="margin-top:6px;font-size:14.5px;line-height:1.35;">
            <a href="${m.url}" style="color:#1d3b2a;font-weight:600;text-decoration:none;">${m.title} ↗</a>
          </div>
          <div style="margin-top:6px;font-size:12px;color:#6b6b63;line-height:1.45;">
            ${metaParts.join(" · ")}
          </div>
        </div>`;
    })
    .join("");

  const overflowNote =
    totalMatchCount > matches.length
      ? `<p style="margin:4px 0 14px;font-size:12.5px;color:#5c5c54;">+ <strong>${
          totalMatchCount - matches.length
        } more matching ${totalMatchCount - matches.length === 1 ? "room" : "rooms"}</strong> waiting on your filtered dashboard.</p>`
      : "";

  return `
    <div style="background:#f4f4f0;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#161615;">
      <div style="max-width:540px;margin:0 auto;">
        <div style="background:#ffffff;border:1px solid #e4e4de;border-radius:12px;padding:22px;">
          <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#1d3b2a;margin-bottom:4px;">Room Radar Alert</div>
          <h2 style="margin:0 0 6px;font-size:19px;font-weight:600;color:#161615;">
            ${matches.length === 1 ? "1 new room deal spotted" : `${matches.length} top room picks spotted`} near ${hubLabel}
          </h2>
          <p style="margin:0 0 16px;font-size:13px;color:#6b6b63;">Ranked by best value for your saved filters:</p>
          ${cardsHtml}
          ${overflowNote}
          <div style="margin-top:16px;">
            <a href="${dashboardUrl}" style="display:inline-block;background:#1d3b2a;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:7px;font-size:13px;font-weight:600;">Open All Matches on Room Radar ↗</a>
          </div>
        </div>
        <div style="text-align:center;margin-top:14px;font-size:11.5px;color:#8a8a80;">
          <a href="${dashboardUrl}" style="color:#6b6b63;text-decoration:underline;">Adjust my filters</a>
          &nbsp;·&nbsp;
          <a href="${unsubUrl}" style="color:#8a8a80;text-decoration:underline;">Unsubscribe (1-click)</a>
        </div>
      </div>
    </div>`;
}

export async function sendAlertEmails(newOrDroppedListings, { forceTest = false } = {}) {
  const { APPS_SCRIPT_WEBHOOK_URL, APPS_SCRIPT_TOKEN, ALERT_SUBSCRIBERS } = process.env;

  if (!APPS_SCRIPT_WEBHOOK_URL || !APPS_SCRIPT_TOKEN) {
    console.log("[Alerts] Apps Script secrets not configured; skipping email dispatch.");
    return;
  }

  if (!newOrDroppedListings.length && !forceTest) {
    console.log("[Alerts] 0 brand-new listings this cycle; no emails sent.");
    return;
  }

  const byEmail = new Map();

  // Optional fallback secret (leave empty or delete ALERT_SUBSCRIBERS secret so only website signups get mail)
  if (ALERT_SUBSCRIBERS) {
    try {
      const parsed = JSON.parse(ALERT_SUBSCRIBERS);
      if (Array.isArray(parsed)) {
        for (const s of parsed) {
          if (s && s.email) byEmail.set(s.email.trim().toLowerCase(), s);
        }
      }
    } catch {}
  }

  try {
    const remoteSubs = await fetchRemoteSubscribers(APPS_SCRIPT_WEBHOOK_URL, APPS_SCRIPT_TOKEN);
    for (const s of remoteSubs) {
      if (s && s.email) byEmail.set(s.email.trim().toLowerCase(), s);
    }
  } catch (err) {
    console.warn(`[Alerts] Could not fetch self-service subscribers: ${err.message}`);
  }

  const subscribers = [...byEmail.values()];
  if (!subscribers.length) {
    console.log("[Alerts] 0 subscribers registered; skipping email dispatch.");
    return;
  }

  for (const sub of subscribers) {
    const allMatches = newOrDroppedListings
      .map((item) => evaluateListingForRule(item, sub))
      .filter(Boolean)
      .sort((a, b) => b.dealScore - a.dealScore || a.effectivePrice - b.effectivePrice);

    if (!allMatches.length) continue;

    const topMatches = allMatches.slice(0, MAX_CARDS_PER_EMAIL);
    const hasUrgentSteal = topMatches.some((m) => m.isGreatDeal);
    const best = topMatches[0];
    const hubLabel = best.hubLabel;

    const subject =
      topMatches.length === 1
        ? `Room Radar · €${best.priceEur}/mo ${best.type} in ${best.city}${best.isGreatDeal ? " (Strong deal)" : ""}`
        : `Room Radar · ${topMatches.length} new picks near ${hubLabel} (from €${Math.min(...topMatches.map((m) => m.priceEur))}/mo)`;

    const dashboardUrl =
      sub.filterLink && sub.filterLink.startsWith("http")
        ? sub.filterLink
        : "https://jfal42.github.io/room-radar/";

    const unsubUrl = `${APPS_SCRIPT_WEBHOOK_URL.trim()}?action=unsubscribe&email=${encodeURIComponent(sub.email.trim().toLowerCase())}`;

    const html = buildAppealEmailHtml({
      matches: topMatches,
      totalMatchCount: allMatches.length,
      hubLabel,
      dashboardUrl,
      unsubUrl
    });

    try {
      const status = await sendViaAppsScript({
        webhookUrl: APPS_SCRIPT_WEBHOOK_URL,
        token: APPS_SCRIPT_TOKEN,
        to: sub.email,
        subject,
        html,
        urgent: hasUrgentSteal,
        forceTest
      });
      if (status === "skipped_cap") {
        console.log(`[Alerts] Skipped ${sub.email} (daily non-urgent cap reached)`);
      } else {
        console.log(`[Alerts] Sent ${topMatches.length} pick(s) to ${sub.email}`);
      }
    } catch (err) {
      console.error(`[Alerts] Failed sending to ${sub.email}: ${err.message}`);
    }
  }
}