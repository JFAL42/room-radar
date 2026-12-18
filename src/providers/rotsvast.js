import { PlaywrightCrawler, Configuration } from "crawlee";
import { resolveDutchLocation } from "../geocoder.js";

const TARGET_URLS = [
  { city: "Rotterdam", url: "https://www.rotsvast.nl/woningaanbod/?type=2&city=Rotterdam&maximumPrice=1800" },
  { city: "Delft", url: "https://www.rotsvast.nl/woningaanbod/?type=2&city=Delft&maximumPrice=1800" }
];

export const rotsvastProvider = {
  name: "Rotsvast",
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
        async requestHandler({ page, request }) {
          const city = request.userData.city;
          await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(2000);

          const cards = await page.$$eval("a[href*='/huren/']", (links) =>
            links.map((a) => {
              const card = a.closest(".residence-list-item, .property-item, article, div") || a;
              return {
                href: a.href,
                text: (card.innerText || "").replace(/\s+/g, " ").trim()
              };
            })
          );

          for (const c of cards) {
            if (!c.href || seen.has(c.href)) continue;
            if (/verhuurd|onder optie|parkeerplaats|garage/i.test(c.text)) continue;

            const priceMatch = c.text.replace(/\./g, "").match(/€\s*(\d{3,4})/);
            const priceEur = priceMatch ? Number(priceMatch[1]) : 0;
            if (!priceEur || priceEur < 250 || priceEur > 1850) continue;

            const slugMatch = c.href.match(/\/huren\/([a-z0-9-]+)-h\d+/i);
            const street = slugMatch
              ? slugMatch[1]
                  .replace(new RegExp(`-${city.toLowerCase()}$`, "i"), "")
                  .replace(/-/g, " ")
                  .replace(/\b\w/g, (ch) => ch.toUpperCase())
              : `${city} Woning`;

            const sizeMatch = c.text.match(/(\d{1,3})\s*m²/i);
            const sizeM2 = sizeMatch ? Number(sizeMatch[1]) : null;
            const type = sizeM2 && sizeM2 < 20 ? "room" : sizeM2 && sizeM2 <= 35 ? "studio" : "apartment";

            seen.add(c.href);
            rawItems.push({
              id: `rotsvast-${c.href.replace(/[^a-z0-9]/gi, "-").slice(-45)}`,
              source: "Rotsvast",
              title: `${street} (${city})`,
              street,
              city,
              postcode: "",
              priceEur,
              inclusive: /\bincl|inbegrepen/i.test(c.text),
              sizeM2,
              type,
              allowsBrp: !/short stay/i.test(c.text),
              femaleOnly: false,
              url: c.href
            });
          }
        }
      },
      config
    );

    await crawler.run(TARGET_URLS.map((t) => ({ url: t.url, userData: t })));

    const enriched = [];
    for (const item of rawItems) {
      const geo = await resolveDutchLocation({ street: item.street, city: item.city });
      enriched.push({ ...item, postcode: geo.postcode || "", lat: geo.lat, lon: geo.lon });
    }

    console.log(`[Rotsvast] Scraped ${enriched.length} listings`);
    return enriched;
  }
};