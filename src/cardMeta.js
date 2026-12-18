export function parseCardMeta(text = "", source = "") {
  const t = text.toLowerCase();

  // 1. Contract classification: "indefinite" | "campus" | "temporary" | "unknown"
  let contract = "unknown";
  const hasDateRange =
    /\b\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\s*(?:t\/m|tot|until|-|–)\s*\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\b/i.test(t);

  if (
    /\b(tijdelijk|temporary|short[\s-]?stay|onderhuur|sublet|bepaalde tijd|max\.?\s*\d+\s*(?:maand|maanden|month|months|jaar|year|years))\b/i.test(t) ||
    hasDateRange
  ) {
    contract = "temporary";
  } else if (/\bcampuscontract\b/i.test(t) || source === "Stadswonen") {
    contract = "campus";
  } else if (/\b(onbepaalde tijd|indefinite|unlimited|vast contract)\b/i.test(t)) {
    contract = "indefinite";
  }

  // 2. Furnishing classification: "furnished" | "upholstered" | "shell" | "unknown"
  let furnishing = "unknown";
  if (/\b(gemeubileerd|furnished)\b/i.test(t) && !/\b(ongemeubileerd|unfurnished)\b/i.test(t)) {
    furnishing = "furnished";
  } else if (/\b(gestoffeerd|upholstered|uncarpeted)\b/i.test(t)) {
    furnishing = "upholstered";
  } else if (/\b(kaal|shell|ongemeubileerd|unfurnished)\b/i.test(t)) {
    furnishing = "shell";
  }

  return { contract, furnishing };
}