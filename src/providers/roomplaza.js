import { CheerioCrawler, Configuration } from "crawlee";
import { resolveDutchLocation } from "../geocoder.js";
import { parseCardMeta } from "../cardMeta.js";

const TARGET_URLS = [
  { city: "Delft", url: "https://www.roomplaza.com/en/html/web/search/home?city=3" },
  { city: "Rotterdam", url: "https://www.roomplaza.com/en/html/web/search/home?city=1" }
];

export const roomplazaProvider = {
  name: "RoomPlaza",
  async scrape() {
    const rawItems = [];
    const seen = new Set();
    const config = new Configuration({ persistStorage: false });

    const crawler = new CheerioCrawler(
      {
        maxRequestsPerCrawl: 4,
        maxConcurrency: 2,
        requestHandlerTimeoutSecs: 25,
        async requestHandler({ $, request }) {
          const city = request.userData.city;

          $("a[href*='/apartment/home/']").each((_, el) => {
            const anchor = $(el);
            const href = anchor.attr("href");
            if (!href) return;

            const cleanPath = href.split("?")[0];
            if (seen.has(cleanPath)) return;

            const card = anchor.closest("div.card, article, li, div[class*='item'], div");
            const text = card.text().replace(/\s+/g, " ").trim();
            const priceMatch = text.replace(/,/g, "").match(/€\s*(\d{3,4})/);
            if (!priceMatch) return;

            const priceEur = Number(priceMatch[1]);
            if (priceEur < 300 || priceEur > 1300) return;

            // Extract street name from descriptions like "...on the Prins Mauritsstraat, Delft"
            const streetRegex = text.match(/(?:on the|at the|in|–|-)\s+([A-Z][A-Za-zÀ-ÿ\s.\-]+?)(?:,\s*(?:Delft|Rotterdam)|\s+in\s+(?:Delft|Rotterdam))/);
            const street = streetRegex ? streetRegex[1].trim() : "";

            const title =
              card.find("h2, h3, h4, .title").first().text().replace(/\s+/g, " ").trim() ||
              (street ? `Student Flatshare – ${street}` : `Student Flatshare ${city}`);

            seen.add(cleanPath);
            rawItems.push({
              id: `roomplaza-${cleanPath.replace(/[^a-z0-9]/gi, "-")}`,
              source: "RoomPlaza",
              title: title.slice(0, 95),
              street,
              city,
              postcode: "",
              priceEur,
              inclusive: false, // RoomPlaza typically charges ~€120 utilities separately
              sizeM2: 12,
              type: "room",
              allowsBrp: true,
              femaleOnly: /female only/i.test(text),
              ...parseCardMeta(`${title} ${text}`, "RoomPlaza"),
              url: href.startsWith("http") ? href : `https://www.roomplaza.com${href}`
            });
          });
        }
      },
      config
    );

    await crawler.run(TARGET_URLS.map((t) => ({ url: t.url, userData: { city: t.city } })));

    const enriched = [];
    for (const item of rawItems) {
      const geo = await resolveDutchLocation({ street: item.street, city: item.city });
      enriched.push({
        ...item,
        postcode: geo.postcode || "",
        lat: geo.lat,
        lon: geo.lon
      });
    }

    console.log(`[RoomPlaza] Scraped ${enriched.length} listings`);
    return enriched;
  }
};