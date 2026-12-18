import { CheerioCrawler, Configuration } from "crawlee";
import { resolveDutchLocation } from "../geocoder.js";
import { parseCardMeta } from "../cardMeta.js";

const TARGET_URLS = [
  { city: "Rotterdam", type: "room", url: "https://kamernet.nl/huren/kamer-rotterdam" },
  { city: "Delft", type: "room", url: "https://kamernet.nl/huren/kamer-delft" },
  { city: "Den Haag", type: "room", url: "https://kamernet.nl/huren/kamer-den-haag" },
  { city: "Rotterdam", type: "studio", url: "https://kamernet.nl/huren/studio-rotterdam" },
  { city: "Delft", type: "studio", url: "https://kamernet.nl/huren/studio-delft" }
];

function parseKamernetJsonMeta(node) {
  const hint = [
    node.availabilityText,
    node.rentalPeriod,
    node.furnishing,
    node.furnishedType,
    node.title,
    node.description
  ]
    .filter(Boolean)
    .join(" ");

  const meta = parseCardMeta(hint, "Kamernet");

  if (meta.contract === "unknown") {
    if (node.endDate || node.isTemporary === true || node.availabilityType === 2) {
      meta.contract = "temporary";
    } else if (node.isIndefinite === true || node.availabilityType === 1) {
      meta.contract = "indefinite";
    }
  }

  if (meta.furnishing === "unknown") {
    if (node.furnishingId === 1 || node.isFurnished === true) meta.furnishing = "furnished";
    else if (node.furnishingId === 2) meta.furnishing = "upholstered";
    else if (node.furnishingId === 3) meta.furnishing = "shell";
  }

  return meta;
}

export const kamernetProvider = {
  name: "Kamernet",
  async scrape() {
    const rawItems = [];
    const seenUrls = new Set();
    const config = new Configuration({ persistStorage: false });

    const crawler = new CheerioCrawler(
      {
        maxRequestsPerCrawl: 6,
        maxConcurrency: 2,
        requestHandlerTimeoutSecs: 30,
        async requestHandler({ $, request }) {
          const fallbackCity = request.userData.city;
          const fallbackType = request.userData.type;

          // Strategy A: Next.js __NEXT_DATA__ JSON payload if present
          const nextDataRaw = $("script#__NEXT_DATA__").html();
          if (nextDataRaw) {
            try {
              const listingMatches = JSON.parse(nextDataRaw);
              const walk = (node) => {
                if (!node || typeof node !== "object") return;
                if (Array.isArray(node)) {
                  node.forEach(walk);
                  return;
                }
                if ((node.listingId || node.id) && (node.totalRent || node.rent) && (node.street || node.city)) {
                  const lid = node.listingId || node.id;
                  const priceEur = Number(node.totalRent || node.rent);
                  const city = node.city || fallbackCity;
                  const street = node.street || "Kamer";
                  const url = node.url
                    ? (node.url.startsWith("http") ? node.url : `https://kamernet.nl${node.url}`)
                    : `https://kamernet.nl/huren/kamer-${city.toLowerCase()}/${lid}`;

                  if (priceEur >= 200 && priceEur <= 1600 && !seenUrls.has(url)) {
                    seenUrls.add(url);
                    rawItems.push({
                      id: `kamernet-${lid}`,
                      source: "Kamernet",
                      title: `${street}, ${city}`,
                      street,
                      city,
                      postcode: (node.postalCode || "").slice(0, 4),
                      lat: node.postalCodeLat || null,
                      lon: node.postalCodeLng || null,
                      priceEur,
                      inclusive: node.isUtilitiesIncluded !== false,
                      sizeM2: Number(node.surfaceArea || node.size) || null,
                      type: fallbackType,
                      allowsBrp: node.isRegistrationPossible !== false,
                      femaleOnly: node.genderId === 2,
                      ...parseKamernetJsonMeta(node),
                      url
                    });
                  }
                }
                Object.values(node).forEach(walk);
              };
              walk(listingMatches);
            } catch {
              // Fall back to HTML card selector below
            }
          }

          // Strategy B: HTML anchor cards (/huren/kamer-..., /huren/studio-...)
          $("a[href*='/huren/kamer-'], a[href*='/huren/studio-'], a[href*='/huren/appartement-']").each((_, el) => {
            const anchor = $(el);
            const href = anchor.attr("href");
            if (!href || !/\/\d+$|-[0-9]{5,}$/.test(href)) return;

            const fullUrl = href.startsWith("http") ? href : `https://kamernet.nl${href}`;
            if (seenUrls.has(fullUrl)) return;

            const card = anchor.closest("div, article, li");
            const text = (anchor.text() + " " + card.text()).replace(/\s+/g, " ").trim();

            const priceMatch = text.replace(/\./g, "").match(/€\s*(\d{3,4})/);
            const priceEur = priceMatch ? Number(priceMatch[1]) : 0;
            if (!priceEur || priceEur < 200 || priceEur > 1600) return;

            const sizeMatch = text.match(/(\d{1,3})\s*m²/i);
            const sizeM2 = sizeMatch ? Number(sizeMatch[1]) : null;
            const slugParts = href.split("/").filter(Boolean);
            const streetSlug = slugParts[2] || "";
            const street =
              streetSlug
                .replace(/-(kamer|studio|appartement)-\d+$/i, "")
                .replace(/-/g, " ")
                .replace(/\b\w/g, (c) => c.toUpperCase()) || "Studentenkamer";

            seenUrls.add(fullUrl);
            rawItems.push({
              id: `kamernet-${href.replace(/[^a-z0-9]/gi, "-").slice(-45)}`,
              source: "Kamernet",
              title: `${street} (${fallbackCity})`,
              street,
              city: fallbackCity,
              postcode: "",
              lat: null,
              lon: null,
              priceEur,
              inclusive: /\bincl/i.test(text),
              sizeM2,
              type: href.includes("studio-") ? "studio" : fallbackType,
              allowsBrp: !/geen inschrijving|no registration/i.test(text),
              femaleOnly: /alleen vrouwen|female only/i.test(text),
              ...parseCardMeta(text, "Kamernet"),
              url: fullUrl
            });
          });
        }
      },
      config
    );

    await crawler.run(TARGET_URLS.map((t) => ({ url: t.url, userData: t })));

    const enriched = [];
    for (const item of rawItems) {
      if (item.lat && item.lon) {
        enriched.push(item);
        continue;
      }
      const geo = await resolveDutchLocation({
        street: item.street,
        postcode: item.postcode,
        city: item.city
      });
      enriched.push({
        ...item,
        postcode: item.postcode || geo.postcode || "",
        lat: geo.lat,
        lon: geo.lon
      });
    }

    console.log(`[Kamernet] Scraped ${enriched.length} listings`);
    return enriched;
  }
};