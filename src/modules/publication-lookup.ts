import type { Fetcher } from "./arxiv-update/fetcher";
import {
  type CandidateSource,
  type PaperTarget,
  type SourceCheck,
  type SourceKey,
} from "../types";
import { getPref } from "../utils/prefs";
import {
  cleanDOI,
  extractBioMedRxivDOI,
  isArxivDOI,
  preprintServerForURL,
} from "../utils/preprint";
import {
  evaluateTitlePair,
  extractYear,
  firstAuthorSurnameMatches,
  titleSimilarity,
} from "../utils/title-match";
import { arxivRef } from "../utils/versions";
import { safeHost, safeURL } from "../utils/url";

export type PublicationKind = "conferencePaper" | "journalArticle";
export type QueryKind = "preprint" | PublicationKind;

export type Publication = {
  kind: PublicationKind;
  title: string;
  authors: string[];
  venue: string;
  source: string;
  date: string;
  doi?: string;
  url?: string;
  conferenceName?: string;
  publisher?: string;
  pages?: string;
  volume?: string;
  issue?: string;
};

export type PublicationQuery = {
  title: string;
  surname: string;
  doi: string;
  url: string;
  year: number;
  kind: QueryKind;
};

export type PublicationCandidate = {
  publication: Publication;
  importId: PaperTarget;
  reviewUrl?: string;
  match: { kind: "exact" | "fuzzy"; score: number };
  sourceKey: SourceKey;
  /** Raw year label used by the update drawer for fuzzy candidates. */
  matchYear?: string;
  /** Set for title-search records that benefit from Crossref/page details. */
  needsEnrichment?: boolean;
};

export type PublicationSearchResult = {
  candidates: PublicationCandidate[];
  failures: string[];
};

export type SourceReporter = (check: SourceCheck) => void;

export type SearchOptions = {
  report?: SourceReporter;
  enrich?: boolean;
  textCache?: Map<string, Promise<string>>;
};

const SOURCE_LABELS: Record<SourceKey, string> = {
  relatedDOI: "Related DOI",
  openAlex: "OpenAlex",
  semanticScholar: "Semantic Scholar",
  dblp: "DBLP",
  pubMed: "PubMed",
  crossref: "Crossref",
  arXivPDF: "arXiv PDF",
};

const CANDIDATE_SOURCE_FOR_KEY: Record<SourceKey, CandidateSource | undefined> =
  {
    relatedDOI: "Related DOI",
    openAlex: "OpenAlex",
    semanticScholar: "Semantic Scholar",
    dblp: "DBLP",
    pubMed: "PubMed",
    crossref: "Crossref",
    arXivPDF: undefined,
  };

export function queryFromItem(item: Zotero.Item): PublicationQuery {
  const creators = item.getCreators();
  const authorType = Zotero.CreatorTypes.getID("author");
  const first =
    creators.find((creator) => creator.creatorTypeID === authorType) ??
    creators[0];
  const kind: QueryKind =
    item.itemType === "preprint"
      ? "preprint"
      : item.itemType === "conferencePaper"
        ? "conferencePaper"
        : "journalArticle";
  return {
    title: item.getField("title"),
    surname: first?.lastName || "",
    doi: item.getField("DOI"),
    url: item.getField("url"),
    year: Number(item.getField("year")) || 0,
    kind,
  };
}

export function fetcherFromText(
  fetchText: (url: string) => Promise<string>,
): Pick<Fetcher, "fetchText" | "fetchJSON"> & Partial<Fetcher> {
  const text = async (url: string) => {
    const body = await fetchText(url);
    return body ?? "";
  };
  return {
    fetchText: text,
    fetchJSON: async <T = any>(url: string) => JSON.parse(await text(url)) as T,
  };
}

export function fetcherFromGet(
  get: (url: string) => Promise<string | null>,
): Pick<Fetcher, "fetchText" | "fetchJSON"> & Partial<Fetcher> {
  const text = async (url: string) => {
    const body = await get(url);
    if (body === null || body === undefined)
      throw new Error(`No response for ${url}`);
    return body;
  };
  return fetcherFromText(text) as Pick<Fetcher, "fetchText" | "fetchJSON"> & {
    request?: Fetcher["request"];
  };
}

function fold(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "");
}

function findMatch(
  q: PublicationQuery,
  p: Publication,
): { kind: "exact" | "fuzzy"; score: number } | undefined {
  if (q.kind !== "preprint" && p.kind !== q.kind) return undefined;
  if (!q.title || !p.title) return undefined;
  const title = evaluateTitlePair(q.title, p.title);
  if (title.kind === "reject") return undefined;
  const exact = title.kind === "exact";
  const sameDOI =
    !!cleanDOI(q.doi) &&
    cleanDOI(q.doi)!.toLowerCase() === cleanDOI(p.doi)?.toLowerCase();
  if (!sameDOI) {
    const surname = fold(q.surname);
    const first = fold(p.authors[0] || "");
    const hasBothAuthors = !!surname && !!first;
    const authorMatches =
      hasBothAuthors && firstAuthorSurnameMatches(surname, first);
    if (hasBothAuthors && !authorMatches) return undefined;
    if (!exact && !authorMatches) return undefined;
    const qYear = extractYear(q.year);
    const pYear = extractYear(p.date);
    const ref = arxivRef(q.url) || arxivRef(q.doi);
    const arxivFirst = ref && /^(\d{2})(0[1-9]|1[0-2])\./.exec(ref.id);
    const arxivYear = arxivFirst ? 2000 + Number(arxivFirst[1]) : undefined;
    if (q.kind === "preprint") {
      const refYear = arxivYear ?? qYear;
      if (refYear !== undefined) {
        if (pYear === undefined) {
          if (!exact) return undefined;
        } else if (pYear < refYear) return undefined;
      } else if (!exact && pYear === undefined) {
        return undefined;
      }
    } else if (
      qYear !== undefined &&
      pYear !== undefined &&
      Math.abs(pYear - qYear) > 2
    ) {
      return undefined;
    }
  }
  return { kind: exact ? "exact" : "fuzzy", score: exact ? 1 : title.score };
}

function targetOf(p: Publication): PaperTarget | undefined {
  const doi = cleanDOI(p.doi);
  if (doi) return { doi };
  if (p.url) return { url: p.url };
  return undefined;
}

function candidateFromPublication(
  q: PublicationQuery,
  p: Publication,
  sourceKey: SourceKey,
  options: {
    importId?: PaperTarget;
    reviewUrl?: string;
    matchYear?: string;
    needsEnrichment?: boolean;
  } = {},
): PublicationCandidate | undefined {
  const match = findMatch(q, p);
  if (!match) return undefined;
  const importId = options.importId ?? targetOf(p);
  if (!importId) return undefined;
  return {
    publication: p,
    importId,
    reviewUrl: options.reviewUrl ?? p.url,
    match,
    sourceKey,
    matchYear: options.matchYear,
    needsEnrichment: options.needsEnrichment,
  };
}

const OFFICIAL_SITES: Record<string, string> = {
  "proceedings.iclr.cc": "ICLR",
  "proceedings.mlr.press": "PMLR",
  "papers.nips.cc": "NeurIPS",
  "papers.neurips.cc": "NeurIPS",
  "proceedings.neurips.cc": "NeurIPS",
  "aclanthology.org": "ACL Anthology",
  "openaccess.thecvf.com": "CVF",
};

export function officialPage(raw: string): string | undefined {
  const u = safeURL(raw);
  if (!u || !Object.hasOwn(OFFICIAL_SITES, u.hostname)) return undefined;
  if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.port)
    return undefined;
  if (/\.pdf$/i.test(u.pathname)) return undefined;
  return "https://" + u.hostname + u.pathname;
}

const pages = (a?: string, b?: string) => (a && b && b !== a ? a + "-" + b : a);

interface Cross {
  type?: string;
  title?: string[];
  DOI?: string;
  author?: { given?: string; family?: string; name?: string }[];
  published?: { "date-parts"?: number[][] };
  "published-print"?: { "date-parts"?: number[][] };
  "published-online"?: { "date-parts"?: number[][] };
  issued?: { "date-parts"?: number[][] };
  "container-title"?: string[];
  event?: { name?: string };
  publisher?: string;
  volume?: string;
  issue?: string;
  page?: string;
}

function crossDate(w: Cross): string {
  const date =
    w.published ?? w["published-print"] ?? w["published-online"] ?? w.issued;
  const parts = date?.["date-parts"]?.[0];
  if (!parts?.length) return "";
  return parts
    .map((n, i) => (i === 0 ? String(n) : String(n).padStart(2, "0")))
    .join("-");
}

function crossPublication(w: Cross): Publication | undefined {
  const doi = cleanDOI(w.DOI);
  const title = w.title?.[0]?.trim();
  if (!title) return undefined;
  const kind =
    w.type === "proceedings-article" ? "conferencePaper" : "journalArticle";
  return {
    kind,
    title,
    authors:
      w.author?.map(
        (a) => a.name || [a.given, a.family].filter(Boolean).join(" "),
      ) || [],
    venue: w["container-title"]?.[0] || w.event?.name || "",
    date: crossDate(w),
    doi,
    url: doi ? "https://doi.org/" + doi : undefined,
    source: "Crossref",
    publisher: w.publisher,
    pages: w.page,
    volume: w.volume,
    issue: w.issue,
    conferenceName: w.event?.name,
  };
}

interface Alex {
  title?: string;
  type?: string;
  publication_year?: number;
  publication_date?: string;
  doi?: string;
  authorships?: { author?: { display_name?: string } }[];
  primary_location?: {
    landing_page_url?: string;
    source?: { display_name?: string; type?: string };
  };
  biblio?: {
    volume?: string;
    issue?: string;
    first_page?: string;
    last_page?: string;
  };
}

function alexPublication(
  w: Alex,
  fallbackTitle = "",
  requireVenue = false,
): Publication | undefined {
  const type = (w.type || "").toLowerCase();
  if (
    ["preprint", "dataset", "erratum", "retraction", "paratext"].includes(type)
  )
    return undefined;
  const loc = w.primary_location;
  const sourceName = loc?.source?.display_name || "";
  const sourceType = (loc?.source?.type || "").toLowerCase();
  if (sourceType === "repository" || /arxiv|biorxiv|medrxiv/i.test(sourceName))
    return undefined;
  const conference = type === "conference-paper" || sourceType === "conference";
  let kind: PublicationKind | undefined;
  if (conference) kind = "conferencePaper";
  else if (
    ["article", "journal-article"].includes(type) ||
    sourceType === "journal"
  )
    kind = "journalArticle";
  if (!kind) return undefined;
  if (requireVenue && !sourceName) return undefined;
  let doi =
    cleanDOI(w.doi) ||
    cleanDOI(loc?.landing_page_url || undefined) ||
    undefined;
  if (doi && isArxivDOI(doi)) doi = undefined;
  const title = (w.title || fallbackTitle).trim();
  if (!title) return undefined;
  const u = safeURL(loc?.landing_page_url || "");
  const forum =
    u?.hostname === "openreview.net" ? u.searchParams.get("id") : null;
  const url = forum
    ? "https://openreview.net/forum?id=" + encodeURIComponent(forum)
    : officialPage(loc?.landing_page_url || "") ||
      (doi ? "https://doi.org/" + doi : undefined);
  return {
    kind,
    source: "OpenAlex",
    title,
    authors:
      w.authorships?.map((a) => a.author?.display_name || "").filter(Boolean) ||
      [],
    venue: sourceName,
    conferenceName: conference ? sourceName : undefined,
    date:
      w.publication_date ||
      (w.publication_year ? String(w.publication_year) : ""),
    doi: doi || undefined,
    url,
    volume: w.biblio?.volume,
    issue: w.biblio?.issue,
    pages: pages(w.biblio?.first_page, w.biblio?.last_page),
  };
}

export async function fetchCachedText(
  fetcher: Fetcher,
  url: string,
  cache?: Map<string, Promise<string>>,
): Promise<string> {
  if (!cache) return fetcher.fetchText(url);
  let pending = cache.get(url);
  if (!pending) {
    pending = fetcher.fetchText(url).catch((err) => {
      if (cache.get(url) === pending) cache.delete(url);
      throw err;
    });
    cache.set(url, pending);
  }
  return pending;
}

function preprintDOIForQuery(q: PublicationQuery): string | undefined {
  const server = preprintServerForURL(q.url);
  const itemDOI = cleanDOI(q.doi);
  if (server === "biorxiv" || server === "medrxiv") {
    return extractBioMedRxivDOI(q.url, itemDOI);
  }
  if (server === "arxiv") {
    const arxivID = arxivRef(q.url)?.id;
    return arxivID ? `10.48550/arXiv.${arxivID}` : itemDOI;
  }
  return itemDOI;
}

async function relatedDOISource(
  q: PublicationQuery,
  fetcher: Fetcher,
  cache?: Map<string, Promise<string>>,
): Promise<PublicationCandidate[]> {
  const server = preprintServerForURL(q.url);
  if (!server) return [];
  let doi: string | undefined;
  if (server === "arxiv") {
    const html = await fetchCachedText(fetcher, q.url, cache);
    doi = cleanDOI(html.match(/data-doi="(?<doi>.*?)"/)?.groups?.doi);
  } else if (server === "biorxiv" || server === "medrxiv") {
    const preprintDOI = extractBioMedRxivDOI(q.url, cleanDOI(q.doi));
    if (!preprintDOI) return [];
    const json = await fetcher.fetchJSON<{
      collection?: Array<{ published?: unknown }>;
    }>(`https://api.${server}.org/details/${server}/${preprintDOI}`);
    const collection = json.collection ?? [];
    for (let i = collection.length - 1; i >= 0; i--) {
      doi = cleanDOI(collection[i]?.published);
      if (doi) break;
    }
  } else if (server === "chemrxiv") {
    const id = q.url.match(/\/(?<id>[\da-f]+)$/)?.groups?.id;
    if (!id) return [];
    const json = await fetcher.fetchJSON<{ vor?: { vorDoi?: unknown } }>(
      `https://chemrxiv.org/engage/chemrxiv/public-api/v1/items/${id}`,
    );
    doi = cleanDOI(json.vor?.vorDoi);
  } else {
    return [];
  }
  if (!doi || isArxivDOI(doi)) return [];
  const publication: Publication = {
    kind: q.kind === "conferencePaper" ? "conferencePaper" : "journalArticle",
    title: q.title,
    authors: [],
    venue: "",
    source: "Related DOI",
    date: q.year ? String(q.year) : "",
    doi,
    url: "https://doi.org/" + doi,
  };
  return [
    {
      publication,
      importId: { doi },
      reviewUrl: publication.url,
      match: { kind: "exact", score: 1 },
      sourceKey: "relatedDOI",
      needsEnrichment: true,
    },
  ];
}

async function directPageSource(
  q: PublicationQuery,
  url: string,
  fetcher: Fetcher,
): Promise<PublicationCandidate[]> {
  const html = await fetcher.fetchText(url);
  const doc = new (Zotero.getMainWindow()!.DOMParser)().parseFromString(
    html,
    "text/html",
  );
  const meta = (key: string) =>
    doc
      .querySelector('meta[name="citation_' + key + '"]')
      ?.getAttribute("content")
      ?.trim() || "";
  const bib = (key: string) =>
    doc.body?.textContent?.match(
      new RegExp("^\\s*" + key + "\\s*=\\s*[{]([^}]+)", "im"),
    )?.[1];
  const title = meta("title").trim();
  if (!title) return [];
  const host = safeURL(url)!.hostname;
  const venue =
    meta("conference_title") || meta("journal_title") || meta("inbook_title");
  const publication: Publication = {
    kind: "conferencePaper",
    source: OFFICIAL_SITES[host] || host,
    title,
    authors: Array.from(
      doc.querySelectorAll('meta[name="citation_author"]'),
      (m) => (m as Element).getAttribute("content") || "",
    ).filter(Boolean),
    venue: bib("booktitle") || venue,
    conferenceName:
      meta("conference_title") ||
      (OFFICIAL_SITES[host] === "NeurIPS" ? "NeurIPS" : ""),
    doi: cleanDOI(meta("doi")),
    date: meta("publication_date").replaceAll("/", "-"),
    volume: meta("volume") || bib("volume"),
    publisher: meta("publisher") || bib("publisher"),
    pages: pages(meta("firstpage"), meta("lastpage")),
    url,
  };
  const candidate = candidateFromPublication(q, publication, "openAlex");
  return candidate ? [{ ...candidate, sourceKey: "openAlex" }] : [];
}

async function openAlexByDOI(
  doi: string,
  q: PublicationQuery,
  fetcher: Fetcher,
): Promise<Publication | undefined> {
  const encoded = doi.split("/").map(encodeURIComponent).join("/");
  const url = `https://api.openalex.org/works/https://doi.org/${encoded}?select=doi,type,title,publication_year,publication_date,authorships,primary_location,biblio`;
  let json: Alex;
  try {
    json = await fetcher.fetchJSON<Alex>(url);
  } catch (e) {
    const err =
      e && typeof e === "object"
        ? (e as { status?: unknown; xmlhttp?: { status?: unknown } })
        : undefined;
    if (err?.status === 404 || err?.xmlhttp?.status === 404) return undefined;
    throw e;
  }
  if (json && "results" in json) return undefined;
  return alexPublication(json, q.title, false);
}

async function openAlexSource(
  q: PublicationQuery,
  fetcher: Fetcher,
): Promise<PublicationCandidate[]> {
  const doi = q.kind === "preprint" ? preprintDOIForQuery(q) : cleanDOI(q.doi);
  if (doi) {
    let fromDOI = await openAlexByDOI(doi, q, fetcher);
    if (fromDOI && q.kind === "preprint") {
      const resolvedDOI = cleanDOI(fromDOI.doi);
      if (
        !resolvedDOI ||
        isArxivDOI(resolvedDOI) ||
        resolvedDOI.toLowerCase() === doi.toLowerCase()
      )
        fromDOI = undefined;
    }
    if (fromDOI) {
      const candidate = candidateFromPublication(q, fromDOI, "openAlex");
      if (candidate) return [candidate];
    }
  }
  const encoded = encodeURIComponent(q.title.replace(/[,|+]/g, " "));
  const url = `https://api.openalex.org/works?filter=title.search:${encoded}&per_page=10`;
  let data: { results?: Alex[] };
  try {
    data = await fetcher.fetchJSON<{ results?: Alex[] }>(url);
  } catch (e) {
    const err =
      e && typeof e === "object"
        ? (e as { status?: unknown; xmlhttp?: { status?: unknown } })
        : undefined;
    if (err?.status === 404 || err?.xmlhttp?.status === 404) return [];
    throw e;
  }
  const hits: PublicationCandidate[] = [];
  for (const work of data?.results || []) {
    const publication = alexPublication(work, "", true);
    if (!publication) continue;
    const candidate = candidateFromPublication(q, publication, "openAlex", {
      matchYear: publication.date.slice(0, 4) || undefined,
      needsEnrichment: true,
    });
    if (candidate) hits.push(candidate);
  }
  hits.sort(
    (a, b) =>
      titleSimilarity(q.title, b.publication.title) -
      titleSimilarity(q.title, a.publication.title),
  );
  return hits;
}

async function semanticScholarSource(
  q: PublicationQuery,
  fetcher: Fetcher,
): Promise<PublicationCandidate[]> {
  if (q.kind !== "preprint" || preprintServerForURL(q.url) !== "arxiv")
    return [];
  const id = arxivRef(q.url)?.id;
  if (!id) return [];
  const url =
    `https://api.semanticscholar.org/graph/v1/paper/ARXIV:${id}` +
    "?fields=title,authors,year,venue,journal,publicationVenue,publicationTypes,externalIds,publicationDate,url";
  const json = await fetcher.fetchJSON<{
    title?: string;
    authors?: { name?: string }[];
    year?: number;
    venue?: string;
    journal?: { name?: string };
    publicationVenue?: { name?: string };
    publicationTypes?: string[];
    publicationDate?: string;
    externalIds?: { DOI?: string };
    url?: string;
  }>(url);
  const doi = cleanDOI(json.externalIds?.DOI);
  if (!doi || isArxivDOI(doi)) return [];
  const types = json.publicationTypes || [];
  const kind: PublicationKind =
    types.includes("Conference") || json.venue
      ? "conferencePaper"
      : "journalArticle";
  const publication: Publication = {
    kind,
    title: (json.title || q.title).trim(),
    authors: (json.authors || []).map((a) => a.name || "").filter(Boolean),
    venue:
      json.journal?.name || json.publicationVenue?.name || json.venue || "",
    date: json.publicationDate || (json.year ? String(json.year) : ""),
    doi,
    url: json.url || "https://doi.org/" + doi,
    source: "Semantic Scholar",
  };
  const candidate = candidateFromPublication(
    q,
    publication,
    "semanticScholar",
    { matchYear: json.year ? String(json.year) : undefined },
  );
  return candidate ? [candidate] : [];
}

interface DBLPHitInfo {
  title?: string;
  venue?: string;
  year?: string;
  doi?: string;
  ee?: string;
  url?: string;
  key?: string;
  pages?: string;
  volume?: string;
  authors?: { author?: { text?: string } | Array<{ text?: string }> };
}

async function dblpSource(
  q: PublicationQuery,
  fetcher: Fetcher,
): Promise<PublicationCandidate[]> {
  const query = q.surname ? `${q.title} ${q.surname}` : q.title;
  const url = `https://dblp.org/search/publ/api?q=${encodeURIComponent(query)}&format=json&h=100`;
  const data = await fetcher.fetchJSON<{
    result?: { hits?: { hit?: Array<{ info?: DBLPHitInfo }> } };
  }>(url);
  const results: PublicationCandidate[] = [];
  for (const hit of data?.result?.hits?.hit || []) {
    const info = hit?.info;
    if (
      !info ||
      typeof info.title !== "string" ||
      !info.venue ||
      !info.year ||
      !info.key
    )
      continue;
    if (info.venue === "CoRR" || /^journals\/corr\//i.test(info.key)) continue;
    if (/arxiv|^corr$/i.test(info.venue)) continue;
    const rows = Array.isArray(info.authors?.author)
      ? info.authors.author
      : info.authors?.author
        ? [info.authors.author]
        : [];
    const authors = rows.map((a) => a.text || "").filter(Boolean);
    const year = String(info.year);
    const kind: PublicationKind = info.key.startsWith("journals/")
      ? "journalArticle"
      : "conferencePaper";
    const doi = cleanDOI(info.doi);
    const reviewUrl =
      info.ee || info.url || (doi ? `https://doi.org/${doi}` : undefined);
    let target: PaperTarget | undefined;
    const publicationURL = info.ee || info.url;
    if (doi && !isArxivDOI(doi)) {
      target = { doi };
    } else if (publicationURL) {
      const host = safeHost(publicationURL);
      if (host === "arxiv.org" || host?.endsWith(".arxiv.org")) continue;
      let importURL = publicationURL;
      if (host === "openreview.net" || host?.endsWith(".openreview.net")) {
        importURL = `https://dblp.org/rec/${info.key}.html?view=bibtex`;
      }
      target = { url: importURL };
    } else {
      // A DBLP record always has an importable BibTeX view, even when the
      // metadata omits the publisher page (and the URL field should stay empty
      // so Refresh does not propose dblp.org as the publication URL).
      target = {
        url: `https://dblp.org/rec/${info.key}.html?view=bibtex`,
      };
    }
    if (!target) continue;
    const fallbackReview = reviewUrl || `https://dblp.org/rec/${info.key}.html`;
    const publication: Publication = {
      kind,
      title: info.title.replace(/\.$/, ""),
      authors,
      venue: info.venue,
      conferenceName: kind === "conferencePaper" ? info.venue : undefined,
      date: year,
      source: "DBLP",
      doi: doi && !isArxivDOI(doi) ? doi : undefined,
      url: publicationURL,
      pages: info.pages,
      volume: info.volume,
    };
    const candidate = candidateFromPublication(q, publication, "dblp", {
      importId: target,
      reviewUrl: fallbackReview,
      matchYear: year,
    });
    if (candidate) results.push(candidate);
  }
  return results;
}

interface PubMedPaper {
  title?: string;
  pubdate?: string;
  fulljournalname?: string;
  authors?: Array<{ name?: string }>;
  articleids?: Array<{ idtype?: string; value?: string }>;
  volume?: string;
  issue?: string;
  pages?: string;
}

function pubmedDOI(info: PubMedPaper): string | undefined {
  for (const idInfo of info.articleids || []) {
    if (idInfo.idtype === "doi") {
      const doi = cleanDOI(idInfo.value);
      if (doi && !isArxivDOI(doi)) return doi;
    }
  }
  return undefined;
}

async function pubMedSource(
  q: PublicationQuery,
  fetcher: Fetcher,
): Promise<PublicationCandidate[]> {
  const term = `(${q.title}) NOT preprint[pt]`;
  const search = await fetcher.fetchJSON<{
    esearchresult?: { idlist?: string[] };
  }>(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&term=${encodeURIComponent(term)}&retmode=json`,
  );
  const ids = search?.esearchresult?.idlist || [];
  if (!ids.length) return [];
  const paperIds = ids.slice(0, 10);
  const summaries = await fetcher.fetchJSON<{
    result?: Record<string, PubMedPaper>;
  }>(
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&id=${paperIds.join(",")}&retmode=json`,
  );
  const results: PublicationCandidate[] = [];
  for (const paperId of paperIds) {
    const info = summaries?.result?.[paperId];
    if (!info || typeof info.title !== "string") continue;
    const doi = pubmedDOI(info);
    if (!doi) continue;
    const publication: Publication = {
      kind: "journalArticle",
      title: info.title,
      authors: (info.authors || []).map((a) => a.name || "").filter(Boolean),
      venue: info.fulljournalname || "",
      date: info.pubdate || "",
      doi,
      url: "https://doi.org/" + doi,
      source: "PubMed",
      volume: info.volume,
      issue: info.issue,
      pages: info.pages,
    };
    const candidate = candidateFromPublication(q, publication, "pubMed", {
      importId: { doi },
      reviewUrl: `https://pubmed.ncbi.nlm.nih.gov/${paperId}/`,
      matchYear: info.pubdate,
    });
    if (candidate) results.push(candidate);
  }
  return results;
}

async function crossrefByDOI(
  doi: string,
  fetcher: Fetcher,
): Promise<Publication | undefined> {
  const json = await fetcher.fetchJSON<{ message?: Cross }>(
    `https://api.crossref.org/works/${encodeURIComponent(doi)}`,
  );
  const message = json?.message;
  if (!message) return undefined;
  const publication = crossPublication(message);
  if (!publication || !publication.doi) return undefined;
  if (publication.doi.toLowerCase() !== doi.toLowerCase()) return undefined;
  return publication;
}

async function crossrefSource(
  q: PublicationQuery,
  fetcher: Fetcher,
): Promise<PublicationCandidate[]> {
  const queryDOI = q.kind !== "preprint" ? cleanDOI(q.doi) : undefined;
  if (queryDOI) {
    try {
      const publication = await crossrefByDOI(queryDOI, fetcher);
      if (publication) {
        const candidate = candidateFromPublication(q, publication, "crossref");
        if (candidate) return [candidate];
      }
    } catch {
      // Fall through to a title search: a stale DOI must not hide a paper.
    }
  }
  const params = new URLSearchParams({
    "query.title": q.title,
    rows: "20",
    select:
      "DOI,title,author,issued,published,published-print,published-online,container-title,event,publisher,volume,issue,page,type",
    filter: "type:journal-article,type:proceedings-article,type:book-chapter",
  });
  const email = getPref("updateSource.crossref.email").trim();
  if (email) params.set("mailto", email);
  if (q.surname) params.set("query.author", q.surname);
  const json = await fetcher.fetchJSON<{ message?: { items?: Cross[] } }>(
    `https://api.crossref.org/works?${params}`,
  );
  const results: PublicationCandidate[] = [];
  for (const work of json?.message?.items || []) {
    const kind: PublicationKind | undefined =
      work.type === "proceedings-article" || work.type === "book-chapter"
        ? "conferencePaper"
        : work.type === "journal-article" || !work.type
          ? "journalArticle"
          : undefined;
    if (!kind) continue;
    if (q.kind !== "preprint" && kind !== q.kind) continue;
    const publication = crossPublication(work);
    if (!publication || !publication.doi) continue;
    const issuedYear = work.issued?.["date-parts"]?.[0]?.[0];
    const candidate = candidateFromPublication(q, publication, "crossref", {
      importId: { doi: publication.doi },
      reviewUrl: `https://doi.org/${publication.doi}`,
      matchYear: issuedYear ? String(issuedYear) : undefined,
    });
    if (candidate) results.push(candidate);
  }
  return results;
}

function sourceCandidates(
  key: SourceKey,
  q: PublicationQuery,
  fetcher: Fetcher,
  cache?: Map<string, Promise<string>>,
): Promise<PublicationCandidate[]> {
  switch (key) {
    case "relatedDOI":
      return relatedDOISource(q, fetcher, cache);
    case "openAlex":
      return openAlexSource(q, fetcher);
    case "semanticScholar":
      return semanticScholarSource(q, fetcher);
    case "dblp":
      return dblpSource(q, fetcher);
    case "pubMed":
      return pubMedSource(q, fetcher);
    case "crossref":
      return crossrefSource(q, fetcher);
    case "arXivPDF":
      return Promise.resolve([]);
  }
}

/** Run one source without preference checks or progress reporting. */
export async function findSource(
  key: Exclude<SourceKey, "arXivPDF">,
  q: PublicationQuery,
  fetcher: Fetcher,
  cache?: Map<string, Promise<string>>,
): Promise<PublicationCandidate[]> {
  return sourceCandidates(key, q, fetcher, cache);
}

function mergePublication(base: Publication, detail: Publication): void {
  for (const [rawKey, rawValue] of Object.entries(detail)) {
    if (!rawValue || rawKey === "source") continue;
    const key = rawKey as keyof Publication;
    if (key === "authors") {
      if (!base.authors.length && Array.isArray(rawValue))
        base.authors = rawValue;
      continue;
    }
    if (key === "url") {
      if (!base.url && typeof rawValue === "string") base.url = rawValue;
      continue;
    }
    if (
      key === "date" &&
      typeof rawValue === "string" &&
      rawValue.length < base.date.length
    )
      continue;
    (base as Record<string, unknown>)[key] = rawValue;
  }
  const labels = new Set(
    [base.source, detail.source]
      .flatMap((s) => s.split(" + "))
      .map((s) => s.trim())
      .filter(Boolean),
  );
  const detailFirst = detail.source.split(" + ");
  const ordered = [
    ...detailFirst,
    ...base.source.split(" + ").filter((label) => !detailFirst.includes(label)),
  ];
  base.source = [...new Set(ordered)]
    .filter((label) => labels.has(label))
    .join(" + ");
}

function candidateKey(c: PublicationCandidate): string {
  const doi = cleanDOI(c.publication.doi);
  if (doi) return "doi:" + doi.toLowerCase();
  if (c.publication.url) return "url:" + c.publication.url;
  return [
    c.publication.kind,
    c.publication.title.toLowerCase(),
    c.publication.venue.toLowerCase(),
    c.publication.date,
  ].join("|");
}

function dedupeCandidates(
  list: PublicationCandidate[],
): PublicationCandidate[] {
  const out: PublicationCandidate[] = [];
  const byKey = new Map<string, PublicationCandidate>();
  for (const candidate of list) {
    const key = candidateKey(candidate);
    const existing = byKey.get(key);
    if (existing) {
      mergePublication(existing.publication, candidate.publication);
      if (candidate.match.kind === "exact")
        existing.match = { kind: "exact", score: 1 };
      else if (
        candidate.match.score > existing.match.score &&
        existing.match.kind === "fuzzy"
      )
        existing.match = candidate.match;
      if (!existing.importId.doi && candidate.importId.doi)
        existing.importId = candidate.importId;
      existing.reviewUrl ??= candidate.reviewUrl;
    } else {
      const copy: PublicationCandidate = {
        ...candidate,
        publication: {
          ...candidate.publication,
          authors: [...candidate.publication.authors],
        },
        importId: { ...candidate.importId },
      };
      byKey.set(key, copy);
      out.push(copy);
    }
  }
  return out;
}

async function enrichCandidate(
  candidate: PublicationCandidate,
  q: PublicationQuery,
  fetcher: Fetcher,
): Promise<PublicationCandidate> {
  const pub = candidate.publication;
  if (candidate.sourceKey === "relatedDOI" && pub.doi) {
    const details: Publication[] = [];
    if (getPref("updateSource.crossref")) {
      try {
        const detail = await crossrefByDOI(pub.doi, fetcher);
        if (detail) details.push(detail);
      } catch (e) {
        ztoolkit.log("Crossref DOI enrichment failed:", String(e));
      }
    }
    if (getPref("updateSource.openAlex")) {
      try {
        const detail = await openAlexByDOI(pub.doi, q, fetcher);
        if (detail) details.push(detail);
      } catch (e) {
        ztoolkit.log("OpenAlex DOI enrichment failed:", String(e));
      }
    }
    for (const detail of details) mergePublication(pub, detail);
    if (pub.url) candidate.reviewUrl = pub.url;
    candidate.needsEnrichment = false;
    return candidate;
  }
  if (!candidate.needsEnrichment) return candidate;
  if (pub.doi && getPref("updateSource.crossref")) {
    try {
      const detail = await crossrefByDOI(pub.doi, fetcher);
      if (detail) {
        const doiMatches =
          !detail.doi ||
          !pub.doi ||
          detail.doi.toLowerCase() === pub.doi.toLowerCase();
        if (doiMatches) mergePublication(pub, detail);
      }
    } catch (e) {
      ztoolkit.log("Crossref enrichment failed:", String(e));
    }
  }
  const link = officialPage(pub.url || "");
  if (link) {
    try {
      const pages = await directPageSource(q, link, fetcher);
      const detail = pages[0]?.publication;
      if (
        detail &&
        (!detail.doi ||
          !pub.doi ||
          detail.doi.toLowerCase() === pub.doi.toLowerCase())
      )
        mergePublication(pub, detail);
    } catch (e) {
      ztoolkit.log("Proceedings page enrichment failed:", String(e));
    }
  }
  candidate.needsEnrichment = false;
  return candidate;
}

export async function findPublications(
  q: PublicationQuery,
  fetcher: Fetcher,
  options: SearchOptions = {},
): Promise<PublicationSearchResult> {
  const failures: string[] = [];
  const cache = options.textCache;
  const track = async (
    key: Exclude<SourceKey, "arXivPDF">,
    run: () => Promise<PublicationCandidate[]>,
  ): Promise<PublicationCandidate[] | undefined> => {
    const label = SOURCE_LABELS[key];
    options.report?.({ key, outcome: "running" });
    try {
      const result = await run();
      options.report?.({
        key,
        outcome: result.length ? "found" : "empty",
      });
      return result;
    } catch (e) {
      ztoolkit.log(`${label} failed:`, String(e));
      failures.push(label);
      options.report?.({
        key,
        outcome: "failed",
        detail: String(e),
      });
      return undefined;
    }
  };
  const enrich = async (list: PublicationCandidate[]) => {
    if (!options.enrich) return list;
    const limited = list.map((candidate, index) => ({ candidate, index }));
    for (const { candidate } of limited) {
      if (!candidate.needsEnrichment) continue;
      if (candidate.sourceKey === "openAlex") {
        // Limit page/DOI enrichment to the strongest title-search hits.
        if (list.indexOf(candidate) >= 3) {
          candidate.needsEnrichment = false;
          continue;
        }
      }
      await enrichCandidate(candidate, q, fetcher);
    }
    return dedupeCandidates(list);
  };

  const link = officialPage(q.url);
  if (link) {
    try {
      const hits = await directPageSource(q, link, fetcher);
      if (hits.length) return { candidates: await enrich(hits), failures };
    } catch (e) {
      ztoolkit.log("Official publication page failed:", String(e));
      failures.push(
        OFFICIAL_SITES[safeURL(link)!.hostname] || "Publication page",
      );
    }
  }

  const server = preprintServerForURL(q.url);
  if (server && getPref("updateSource.doi")) {
    const hits = await track("relatedDOI", () =>
      relatedDOISource(q, fetcher, cache),
    );
    if (hits?.length) return { candidates: await enrich(hits), failures };
  }

  if (q.kind !== "preprint") {
    const doi = cleanDOI(q.doi);
    if (doi && getPref("updateSource.crossref")) {
      const hits = await track("crossref", async () => {
        const publication = await crossrefByDOI(doi, fetcher);
        if (!publication) return [];
        const candidate = candidateFromPublication(q, publication, "crossref");
        return candidate ? [candidate] : [];
      });
      if (hits?.length) return { candidates: await enrich(hits), failures };
    }
  }

  const sources: {
    key: Exclude<SourceKey, "arXivPDF">;
    enabled: boolean;
    run: () => Promise<PublicationCandidate[]>;
  }[] = [
    {
      key: "openAlex",
      enabled: getPref("updateSource.openAlex"),
      run: () => sourceCandidates("openAlex", q, fetcher, cache),
    },
    {
      key: "semanticScholar",
      enabled: getPref("updateSource.semanticScholar"),
      run: () => sourceCandidates("semanticScholar", q, fetcher, cache),
    },
    {
      key: "dblp",
      enabled: getPref("updateSource.dblp"),
      run: () => sourceCandidates("dblp", q, fetcher, cache),
    },
    {
      key: "pubMed",
      enabled: getPref("updateSource.pubmed"),
      run: () => sourceCandidates("pubMed", q, fetcher, cache),
    },
    {
      key: "crossref",
      enabled: getPref("updateSource.crossref"),
      run: () => sourceCandidates("crossref", q, fetcher, cache),
    },
  ];

  const collected: PublicationCandidate[] = [];
  for (const source of sources) {
    if (!source.enabled) continue;
    const hits = await track(source.key, source.run);
    if (!hits?.length) continue;
    const enriched = await enrich(hits);
    collected.push(...enriched);
    if (enriched.some((candidate) => candidate.match.kind === "exact")) break;
  }
  return { candidates: dedupeCandidates(collected), failures };
}
