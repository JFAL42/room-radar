import { CheerioCrawler, Configuration, sleep } from "crawlee";
import { resolveDutchLocation } from "../geocoder.js";
import { parseCardMeta } from "../cardMeta.js";

const TARGET_URLS = [
  { city: "Rotterdam", fallbackType: "room", url: "https://www.huurwoningen.nl/kamer/huren/rotterdam/" },
  { city: "Delft", fallbackType: "room", url: "https://www.huurwoningen.nl/kamer/huren/delft/" }
];

export const huurwoningenProvider = {
  name: "Huurwoningen.nl",
  async scrape() {
    // Brief cooldown so it doesn't collide with Pararius on the same firewall
    await sleep(3500);

    const rawItems = [];
    const seen = new Set();
    const config = new Configuration({ persistStorage: false });

    const crawler = new CheerioCrawler(
      {
        maxRequestsPerCrawl: 2,
        maxConcurrency: 1,
        maxRequestRetries: 0,
        requestHandlerTimeoutSecs: 25,
        failedRequestHandler() {
          // Quietly skip if temporarily 403 cooldown-blocked
        },
        async requestHandler({ $, request }) {
          const { city, fallbackType } = request.userData;

          $("section.listing-search-item, li.search-list__item--listing, a[href*='/huren/']").each((_, el) => {
            const node = $(el);
            const anchor = node.is("a")
              ? node
              : node.find("a.listing-search-item__link--title, h2 a, a[href*='/huren/']").first();

            const href = anchor.attr("href");
            if (!href || !/\/huren\/.+\/\d+\/?/.test(href)) return;

            const fullUrl = href.startsWith("http") ? href : `https://www.huurwoningen.nl${href}`;
            if (seen.has(fullUrl)) return;

            const card = node.is("a") ? node.closest("section, li, article, div") : node;
            const cardText = card.text().replace(/\s+/g, " ").trim();
            if (/woningruil|parkeer|garage|berging/i.test(cardText)) return;

            const title =
              anchor.text().replace(/\s+/g, " ").trim() ||
              card.find("h2, h3").first().text().replace(/\s+/g, " ").trim();
            if (!title) return;

            const priceMatch = cardText.replace(/\./g, "").match(/€\s*(\d{3,4})/);
            const priceEur = priceMatch ? Number(priceMatch[1]) : 0;
            if (!priceEur || priceEur < 250 || priceEur > 1650) return;

            const pcMatch = cardText.match(/\b(\d{4}\s?[A-Z]{2})\b/i);
            const postcode = pcMatch ? pcMatch[1].replace(/\s+/g, "").toUpperCase() : "";

            const sizeMatch = cardText.match(/(\d{1,3})\s*m²/i);
            const sizeM2 = sizeMatch ? Number(sizeMatch[1]) : null;

            const type = /\b(kamer|room)\b/i.test(title)
              ? "room"
              : /\bstudio\b/i.test(title)
              ? "studio"
              : fallbackType;

            const street = title
              .replace(/^(kamer|studio|appartement|huis|woning)\s+/i, "")
              .trim();

            seen.add(fullUrl);
            rawItems.push({
              id: `huurwoningen-${href.replace(/[^a-z0-9]/gi, "-").replace(/-+/g, "-")}`,
              source: "Huurwoningen.nl",
              title,
              street,
              city,
              postcode,
              priceEur,
              inclusive: /\bincl/i.test(cardText),
              sizeM2,
              type,
              allowsBrp: !/geen inschrijving|no registration/i.test(cardText),
              femaleOnly: /alleen vrouwen|female only/i.test(cardText),
              ...parseCardMeta(`${title} ${cardText}`, "Huurwoningen.nl"),
              url: fullUrl
            });
          });

          await sleep(2500);
        }
      },
      config
    );

    await crawler.run(TARGET_URLS.map((t) => ({ url: t.url, userData: t })));

    const enriched = [];
    for (const item of rawItems) {
      const geo = await resolveDutchLocation({
        street: item.street,
        postcode: item.postcode,
        city: item.city
      });
      enriched.push({
        ...item,
        postcode: item.postcode ? item.postcode.slice(0, 4) : geo.postcode || "",
        lat: geo.lat,
        lon: geo.lon
      });
    }

    console.log(`[Huurwoningen.nl] Scraped ${enriched.length} listings`);
    return enriched;
  }
};