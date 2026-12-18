import { CheerioCrawler, Configuration } from "crawlee";
import { resolveDutchLocation } from "../geocoder.js";
import { parseCardMeta } from "../cardMeta.js";

const TARGET_URLS = [
  { city: "Rotterdam", url: "https://www.pararius.nl/huurwoningen/rotterdam/0-1500/sorteer-datum-aflopend" },
  { city: "Delft", url: "https://www.pararius.nl/huurwoningen/delft/0-1500/sorteer-datum-aflopend" },
  { city: "Schiedam", url: "https://www.pararius.nl/huurwoningen/schiedam/0-1500/sorteer-datum-aflopend" }
];

export const parariusProvider = {
  name: "Pararius",
  async scrape() {
    const rawItems = [];
    const config = new Configuration({ persistStorage: false });

    const crawler = new CheerioCrawler(
      {
        maxRequestsPerCrawl: 5,
        maxConcurrency: 1,
        requestHandlerTimeoutSecs: 30,
        async requestHandler({ $, request }) {
          const city = request.userData.city;

          $("section.listing-search-item, li.search-list__item--listing").each((_, el) => {
            const card = $(el);
            const titleEl = card.find("a.listing-search-item__link--title, h2 a").first();
            const title = titleEl.text().replace(/\s+/g, " ").trim();
            const href = titleEl.attr("href");
            if (!title || !href) return;

            if (/parkeer|garage|berging|parking/i.test(title)) return;

            const priceText = card.find(".listing-search-item__price").text().replace(/\s+/g, " ").trim();
            const priceMatch = priceText.replace(/\./g, "").match(/€\s*(\d+)/);
            const priceEur = priceMatch ? Number(priceMatch[1]) : 0;
            if (!priceEur || priceEur < 250) return;

            const subTitle = card.find(".listing-search-item__sub-title, [class*='sub-title']").text().replace(/\s+/g, " ").trim();
            const pcMatch = subTitle.match(/\b(\d{4}\s?[A-Z]{2}|\d{4})\b/i);
            const postcode = pcMatch ? pcMatch[1].replace(/\s+/g, "").toUpperCase() : "";

            const cardText = card.text().replace(/\s+/g, " ");
            const sizeMatch = cardText.match(/(\d+)\s*m²/i);
            const sizeM2 = sizeMatch ? Number(sizeMatch[1]) : null;

            const lower = `${title} ${cardText}`.toLowerCase();
            const type = /\b(kamer|room)\b/i.test(title)
              ? "room"
              : /\bstudio\b/i.test(title)
              ? "studio"
              : "apartment";

            const street = title
              .replace(/^(kamer|studio|appartement|huis|woning)\s+/i, "")
              .trim();

            rawItems.push({
              id: `pararius-${href.replace(/[^a-z0-9]/gi, "-").replace(/-+/g, "-")}`,
              source: "Pararius",
              title,
              street,
              city,
              postcode,
              priceEur,
              inclusive: /\bincl/i.test(priceText) || /\binclusief\b/i.test(lower),
              sizeM2,
              type,
              allowsBrp: !/geen inschrijving|no registration/i.test(lower),
              femaleOnly: /alleen vrouwen|female only|ladies only/i.test(lower),
              ...parseCardMeta(lower, "Pararius"),
              url: href.startsWith("http") ? href : `https://www.pararius.nl${href}`
            });
          });
        }
      },
      config
    );

    await crawler.run(TARGET_URLS.map((t) => ({ url: t.url, userData: { city: t.city } })));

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

    console.log(`[Pararius] Scraped ${enriched.length} listings`);
    return enriched;
  }
};