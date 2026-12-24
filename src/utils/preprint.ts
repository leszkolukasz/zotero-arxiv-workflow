import { safeHost, safeURL } from "./url";

export type PreprintServer =
  "arxiv" | "biorxiv" | "medrxiv" | "chemrxiv" | "psyarxiv";

const HOST_TO_PREPRINT_SERVER: ReadonlyMap<string, PreprintServer> = new Map([
  ["arxiv.org", "arxiv"],
  ["biorxiv.org", "biorxiv"],
  ["medrxiv.org", "medrxiv"],
  ["chemrxiv.org", "chemrxiv"],
  ["osf.io", "psyarxiv"],
]);

/**
 * Identify the preprint server for a URL, treating an optional leading `www.`
 * as equivalent to the bare apex host.
 */
export function preprintServerForURL(url: string): PreprintServer | undefined {
  const host = safeHost(url);
  if (!host) return undefined;
  return HOST_TO_PREPRINT_SERVER.get(host.replace(/^www\./, ""));
}

export function isKnownPreprintURL(url: string): boolean {
  return preprintServerForURL(url) !== undefined;
}

/** Extract a valid DOI from an API/URL field, rejecting placeholders. */
export function cleanDOI(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const normalized = raw.trim().replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "");
  const cleaned = Zotero.Utilities.cleanDOI(normalized) ?? undefined;
  return cleaned && /^10\.\d{4,9}\/\S+$/i.test(cleaned) ? cleaned : undefined;
}

export function isArxivDOI(raw: string): boolean {
  return /^10\.48550\//i.test(raw.trim());
}

/**
 * Extract the versionless DOI from a bioRxiv/medRxiv URL (supporting both
 * legacy `10.1101` and openRxiv `10.64898` prefixes, versioned or versionless
 * `content/` and `lookup/doi/` paths, and view suffixes like `.abstract` or
 * `.full.pdf+html`), falling back to the item's DOI field when the URL has no
 * embedded DOI (e.g. legacy `/content/early/...` links).
 */
export function extractBioMedRxivDOI(
  url: string,
  itemDOI?: string,
): string | undefined {
  const pathname = safeURL(url)?.pathname;
  const fromURL = pathname?.match(
    /\/(?<doi>10\.\d{4,9}\/\d+(?:\.\d+)*)(?:v\d+)?(?:\.[a-z+]+)*\/?$/i,
  )?.groups?.doi;
  if (fromURL) return fromURL;
  const cleaned = cleanDOI(itemDOI);
  return cleaned?.replace(/v\d+$/i, "");
}
