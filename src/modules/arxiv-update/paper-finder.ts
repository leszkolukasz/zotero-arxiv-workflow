import { getPref } from "../../utils/prefs";
import { safeURL } from "../../utils/url";
import { extractYear } from "../../utils/title-match";
import {
  cleanDOI,
  extractBioMedRxivDOI,
  isKnownPreprintURL,
  preprintServerForURL,
  type PreprintServer,
} from "../../utils/preprint";
import {
  findPublications,
  findSource,
  fetchCachedText,
  queryFromItem,
  type PublicationCandidate,
  type PublicationQuery,
} from "../publication-lookup";
import type { Fetcher } from "./fetcher";
import {
  ArXivPaperIdentifier,
  CandidateSource,
  PaperIdentifier,
  SourceCheck,
  TentativePaperIdentifier,
} from "../../types";

export {
  extractBioMedRxivDOI,
  isKnownPreprintURL,
  preprintServerForURL,
  type PreprintServer,
};

/**
 * Reports one source's state: `running` before the query, then exactly one of
 * `found`/`empty`/`failed`. Each call is a complete `SourceCheck`.
 */
export type SourceReporter = (check: SourceCheck) => void;

// Extract the arXiv version (e.g. 3 from "arXiv:1234.5678v3", 2 from the
// old-style "arXiv:hep-th/9612115v2") embedded in a PDF's full text.
export function extractPDFVersion(fullText: string): number | undefined {
  const match = fullText.match(
    /arXiv:(?:[a-z][a-z.-]*\/\d{7}|\d{4}\.\d{4,5})v(\d+)/i,
  );
  return match ? parseInt(match[1], 10) : undefined;
}

// Highest arXiv version across an item's PDF full texts. `hasPDF` is true iff
// at least one PDF attachment contributed text.
export function localarXivVersion(pdfFullTexts: string[]): {
  hasPDF: boolean;
  version: number;
} {
  let version = 0;
  for (const fullText of pdfFullTexts) {
    const v = extractPDFVersion(fullText);
    if (v !== undefined && v > version) version = v;
  }
  return { hasPDF: pdfFullTexts.length > 0, version };
}

// Extract the latest arXiv version shown on the abstract page
// (e.g. 2 from '<strong>[v2]</strong>').
export function extractOnlineVersion(html: string): number | undefined {
  const match = html.match(/<strong>\[v(\d+)\]<\/strong>/);
  return match ? parseInt(match[1], 10) : undefined;
}

// Extract the canonical PDF URL from arXiv's Highwire Press meta tag.
export function extractArXivPDFURL(html: string): string | undefined {
  const match =
    html.match(
      /<meta\s+[^>]*\bname=["']citation_pdf_url["'][^>]*\bcontent=["']([^"']+)["'][^>]*>/i,
    ) ??
    html.match(
      /<meta\s+[^>]*\bcontent=["']([^"']+)["'][^>]*\bname=["']citation_pdf_url["'][^>]*>/i,
    );
  const url = match?.[1];
  return url && safeURL(url) ? url : undefined;
}

function candidateSource(c: PublicationCandidate): CandidateSource {
  switch (c.sourceKey) {
    case "relatedDOI":
      return "Related DOI";
    case "openAlex":
      return "OpenAlex";
    case "semanticScholar":
      return "Semantic Scholar";
    case "dblp":
      return "DBLP";
    case "pubMed":
      return "PubMed";
    case "crossref":
      return "Crossref";
    default:
      return "OpenAlex";
  }
}

function candidateYear(c: PublicationCandidate): string | undefined {
  if (c.matchYear) return c.matchYear;
  const year = extractYear(c.publication.date);
  return year ? String(year) : c.publication.date || undefined;
}

function toPaperIdentifier(c: PublicationCandidate): PaperIdentifier {
  let base: PaperIdentifier;
  if (c.importId.doi) {
    base = { doi: c.importId.doi, title: "Published PDF" };
  } else {
    base = { url: c.importId.url as string, title: "Published PDF" };
  }
  if (c.match.kind !== "fuzzy") return base;
  const tentative: TentativePaperIdentifier = {
    ...base,
    title: "Published PDF",
    tentative: true,
    candidate: {
      source: candidateSource(c),
      candidateTitle: c.publication.title,
      publication: c.publication.venue || undefined,
      year: candidateYear(c),
      score: c.match.score,
      url: c.reviewUrl,
    },
  };
  return tentative;
}

export class PaperFinder {
  preprintURL: string;
  title: string;
  item: Zotero.Item;
  private readonly preprintServer: PreprintServer;
  private readonly query: PublicationQuery;
  private readonly textCache = new Map<string, Promise<string>>();

  constructor(
    preprintItem: Zotero.Item,
    private fetch: Fetcher,
  ) {
    this.item = preprintItem;
    this.preprintURL = preprintItem.getField("url");
    this.title = preprintItem.getDisplayTitle();
    const server = preprintServerForURL(this.preprintURL);
    if (!server) {
      throw new Error(`${this.preprintURL} is not a valid preprint server URL`);
    }
    this.preprintServer = server;
    this.query = queryFromItem(preprintItem);
  }

  /**
   * Locate a published version through the shared publication engine.
   * Returns a verified exact match immediately; a fuzzy match stays tentative
   * for user confirmation. This is the same source/query pipeline used by
   * "Refresh publication metadata".
   */
  async findPublished(
    report?: SourceReporter,
  ): Promise<PaperIdentifier | undefined> {
    const { candidates } = await findPublications(this.query, this.fetch, {
      report,
      enrich: false,
      textCache: this.textCache,
    });
    const exact = candidates.find((c) => c.match.kind === "exact");
    if (exact) return toPaperIdentifier(exact);
    let best: PublicationCandidate | undefined;
    for (const candidate of candidates) {
      if (candidate.match.kind !== "fuzzy") continue;
      if (!best || isBetterFuzzy(candidate, best)) best = candidate;
    }
    if (best) {
      ztoolkit.log(
        `Tentative match "${best.publication.title}" (score=${best.match.score})`,
      );
      return toPaperIdentifier(best);
    }
    return undefined;
  }

  private async source(
    key:
      | "relatedDOI"
      | "openAlex"
      | "semanticScholar"
      | "dblp"
      | "pubMed"
      | "crossref",
  ): Promise<PaperIdentifier[]> {
    const candidates = await findSource(
      key,
      this.query,
      this.fetch,
      this.textCache,
    );
    return candidates.map(toPaperIdentifier);
  }

  async relatedDOI(): Promise<PaperIdentifier[]> {
    return this.source("relatedDOI");
  }

  async openAlex(): Promise<PaperIdentifier[]> {
    return this.source("openAlex");
  }

  async semanticScholar(): Promise<PaperIdentifier[]> {
    return this.source("semanticScholar");
  }

  async dblp(): Promise<PaperIdentifier[]> {
    return this.source("dblp");
  }

  async pubMed(): Promise<PaperIdentifier[]> {
    return this.source("pubMed");
  }

  async crossref(): Promise<PaperIdentifier[]> {
    return this.source("crossref");
  }

  /**
   * Check arXiv for a newer revision PDF when the arXiv source is enabled.
   * Reuses the cached abstract HTML if `relatedDOI` fetched it.
   */
  async findArXiv(
    report?: SourceReporter,
  ): Promise<ArXivPaperIdentifier | undefined> {
    if (!getPref("updateSource.arXiv")) return undefined;
    report?.({ key: "arXivPDF", outcome: "running" });
    try {
      const result = await this.arXivPDF();
      report?.({
        key: "arXivPDF",
        outcome: result ? "found" : "empty",
      });
      return result;
    } catch (e) {
      ztoolkit.log("arXivPDF failed:", String(e));
      report?.({ key: "arXivPDF", outcome: "failed", detail: String(e) });
      return undefined;
    }
  }

  async arXivPDF(): Promise<ArXivPaperIdentifier | undefined> {
    if (this.preprintServer !== "arxiv") return undefined;
    const pdfTexts: string[] = [];
    for (const attachmentID of this.item.getAttachments()) {
      const attachment = await Zotero.Items.getAsync(attachmentID);
      if (!attachment || !attachment.isPDFAttachment()) continue;
      const fullText = await Zotero.PDFWorker.getFullText(attachmentID, 1);
      pdfTexts.push(fullText.text);
    }
    const { hasPDF, version: localVersion } = localarXivVersion(pdfTexts);
    ztoolkit.log(`Current arXiv version: ${localVersion}`);
    if (hasPDF && localVersion === 0) return undefined;
    const htmlContent = await fetchCachedText(
      this.fetch,
      this.preprintURL,
      this.textCache,
    );
    const onlineVersion = extractOnlineVersion(htmlContent);
    if (onlineVersion === undefined) return undefined;
    if (hasPDF && onlineVersion <= localVersion) return undefined;
    const pdfUrl = extractArXivPDFURL(htmlContent);
    if (!pdfUrl) return undefined;
    return {
      url: this.preprintURL,
      pdfUrl,
      title: `arXiv v${onlineVersion} PDF`,
    };
  }
}

function isBetterFuzzy(
  next: PublicationCandidate,
  current: PublicationCandidate,
): boolean {
  if (next.match.score !== current.match.score) {
    return next.match.score > current.match.score;
  }
  const nextDOI = Boolean(cleanDOI(next.publication.doi));
  const currentDOI = Boolean(cleanDOI(current.publication.doi));
  if (nextDOI !== currentDOI) return nextDOI;
  return (
    (extractYear(next.matchYear ?? next.publication.date) ?? -1) >
    (extractYear(current.matchYear ?? current.publication.date) ?? -1)
  );
}
