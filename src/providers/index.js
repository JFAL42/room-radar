import { CONFIG } from "../config.js";
import { parariusProvider } from "./pararius.js";
import { huurwoningenProvider } from "./huurwoningen.js";
import { kamernetProvider } from "./kamernet.js";
import { stadswonenProvider } from "./stadswonen.js";
import { roomplazaProvider } from "./roomplaza.js";

export function getActiveProviders() {
  if (!CONFIG.ENABLE_LIVE_SCRAPE) return [];
  return [
    kamernetProvider,
    parariusProvider,
    roomplazaProvider,
    huurwoningenProvider,
    stadswonenProvider
  ];
}