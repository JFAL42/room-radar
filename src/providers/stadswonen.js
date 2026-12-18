import { PlaywrightCrawler, Configuration } from "crawlee";
import { resolveDutchLocation } from "../geocoder.js";
import { parseCardMeta } from "../cardMeta.js";

export const stadswonenProvider = {
  name: "Stadswonen Rotterdam",
  async scrape() {
    const rawItems = [];
    const seen = new Set();
    const config = new Configuration({ persistStorage: false });

    const crawler = new PlaywrightCrawler(
      {
        maxRequestsPerCrawl: 1,
        maxConcurrency: 1,
        headless: true,
        requestHandlerTimeoutSecs: 45,
        failedRequestHandler() {},
        async requestHandler({ page }) {
          await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
          await page.waitForTimeout(2000);

          const cards = await page.$$eval("a[href*='/aanbod/']", (links) =>
            links.map((a) => ({
              href: a.href,
              text: (a.innerText || a.textContent || "").replace(/\s+/g, " ").trim()
            }))
          );

          for (const c of cards) {
            const slugMatch = c.href.match(/\/aanbod\/([a-f0-9]{16,}-[a-z0-9-]+)/i);
            if (!slugMatch || seen.has(slugMatch[1])) continue;
            if (/parkeer|berging|bedrijfsruimte/i.test(c.text)) continue;

            const priceMatch = c.text.replace(/\./g, "").match(/€\s*(\d{3,4})(?:,\d{2})?/);
            const priceEur = priceMatch ? Number(priceMatch[1]) : 0;
            if (!priceEur || priceEur < 250 || priceEur > 1350) continue;

            const rawStreet = slugMatch[1]
              .replace(/^[a-f0-9]+-/i, "")
              .replace(/-/g, " ")
              .replace(/\b\w/g, (ch) => ch.toUpperCase());

            const sizeMatch = c.text.match(/(\d{1,3})\s*m²/i);
            const type = /studio/i.test(c.text)
              ? "studio"
              : /appartement/i.test(c.text)
              ? "apartment"
              : "room";

            seen.add(slugMatch[1]);
            rawItems.push({
              id: `stadswonen-${slugMatch[1].slice(0, 40)}`,
              source: "Stadswonen",
              title: `${rawStreet} (Stadswonen)`,
              street: rawStreet.replace(/\s+\d+[a-z]*$/i, ""),
              city: "Rotterdam",
              postcode: "",
              priceEur,
              inclusive: !/excl/i.test(c.text),
              sizeM2: sizeMatch ? Number(sizeMatch[1]) : null,
              type,
              allowsBrp: true,
              femaleOnly: false,
              ...parseCardMeta(c.text, "Stadswonen"),
              url: c.href
            });
          }
        }
      },
      config
    );

    await crawler.run(["https://www.stadswonenrotterdam.nl/nl/aanbod"]);

    const enriched = [];
    for (const item of rawItems) {
      const geo = await resolveDutchLocation({ street: item.street, city: "Rotterdam" });
      enriched.push({ ...item, postcode: geo.postcode || "", lat: geo.lat, lon: geo.lon });
    }

    console.log(`[Stadswonen] Scraped ${enriched.length} listings`);
    return enriched;
  }
};