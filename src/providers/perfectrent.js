import { PlaywrightCrawler, Configuration } from "crawlee";
import { resolveDutchLocation } from "../geocoder.js";

export const perfectRentProvider = {
  name: "Perfect Rent",
  async scrape() {
    const rawItems = [];
    const seen = new Set();
    const config = new Configuration({ persistStorage: false });

    const crawler = new PlaywrightCrawler(
      {
        maxRequestsPerCrawl: 2,
        maxConcurrency: 1,
        headless: true,
        requestHandlerTimeoutSecs: 40,
        failedRequestHandler() {},
        async requestHandler({ page }) {
          await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(1500);

          const cards = await page.$$eval("a[href*='/aanbod/woning/']", (links) =>
            links.map((a) => {
              const card = a.closest("li, article, div") || a;
              return {
                href: a.href,
                text: (card.innerText || "").replace(/\s+/g, " ").trim()
              };
            })
          );

          for (const c of cards) {
            if (!c.href || seen.has(c.href)) continue;
            if (/\b(verhuurd|bezichtiging vol|parkeerplaats|autolift|bedrijventerreinen)\b/i.test(c.text)) continue;

            const priceMatch = c.text.replace(/\./g, "").match(/€\s*(\d{3,4})/);
            const priceEur = priceMatch ? Number(priceMatch[1]) : 0;
            if (!priceEur || priceEur < 325 || priceEur > 2200) continue;

            const slugMatch = c.href.match(/\/woning\/([a-z0-9-]+)\//i);
            const street = slugMatch
              ? slugMatch[1].replace(/-/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase())
              : "Rotterdam Woning";

            const sizeMatch = c.text.match(/(\d{1,3})\s*m²/i);
            const sizeM2 = sizeMatch ? Number(sizeMatch[1]) : null;
            const type = sizeM2 && sizeM2 < 24 ? "room" : sizeM2 && sizeM2 <= 38 ? "studio" : "apartment";

            seen.add(c.href);
            rawItems.push({
              id: `perfectrent-${c.href.replace(/[^a-z0-9]/gi, "-").slice(-45)}`,
              source: "Perfect Rent",
              title: `${street} (Rotterdam)`,
              street,
              city: "Rotterdam",
              postcode: "",
              priceEur,
              inclusive: /\bincl\.?\b/i.test(c.text) && !/p\.m\.\s*ex/i.test(c.text),
              sizeM2,
              type,
              allowsBrp: true,
              femaleOnly: false,
              url: c.href
            });
          }
        }
      },
      config
    );

    await crawler.run(["https://www.perfectrent.nl/nl", "https://www.perfectrent.nl/nl/woningen/huur"]);

    const enriched = [];
    for (const item of rawItems) {
      const geo = await resolveDutchLocation({ street: item.street, city: item.city });
      enriched.push({ ...item, postcode: geo.postcode || "", lat: geo.lat, lon: geo.lon });
    }

    console.log(`[Perfect Rent] Scraped ${enriched.length} listings`);
    return enriched;
  }
};