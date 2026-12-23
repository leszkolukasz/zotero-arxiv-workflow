import {
  normalizeTitle,
  titleSimilarity,
  firstAuthorSurnameMatches,
} from "../../utils/title-match";
import { safeURL } from "../../utils/url";
export type Query = {
  title: string;
  surname: string;
  doi: string;
  url: string;
  year: number;
  conference: boolean;
};
type Publication = {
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
type Get = (url: string) => Promise<string | null>;
const cleanDOI = (v = "") => {
  const id = (v || "").trim().replace(/^https?:\/\/(?:dx\.)?doi.org\//i, "");
  return /^10\.\d{4,9}\/\S+$/i.test(id) && !/^10\.48550\//i.test(id) ? id : "";
};
const pages = (a?: string, b?: string) => (a && b && b !== a ? a + "-" + b : a);
const sites: Record<string, string> = {
  "proceedings.mlr.press": "PMLR",
  "papers.nips.cc": "NeurIPS",
  "papers.neurips.cc": "NeurIPS",
  "proceedings.neurips.cc": "NeurIPS",
  "aclanthology.org": "ACL Anthology",
  "openaccess.thecvf.com": "CVF",
};
function official(raw: string) {
  const u = safeURL(raw);
  if (
    !u ||
    !Object.hasOwn(sites, u.hostname) ||
    !/^https?:$/.test(u.protocol) ||
    u.username ||
    u.password ||
    u.port ||
    /\.pdf$/i.test(u.pathname)
  )
    return;
  return "https://" + u.hostname + u.pathname;
}
export function matches(q: Query, p: Publication) {
  const exact = normalizeTitle(q.title) === normalizeTitle(p.title);
  const sameDOI =
    !!cleanDOI(q.doi) &&
    cleanDOI(q.doi).toLowerCase() === cleanDOI(p.doi).toLowerCase();
  if (!p.title || !q.title) return false;
  const author = firstAuthorSurnameMatches(q.surname, p.authors[0]);
  if (q.surname && p.authors[0] && !author) return false;
  if (
    !sameDOI &&
    q.year &&
    Number(p.date?.slice(0, 4)) &&
    Math.abs(q.year - Number(p.date.slice(0, 4))) > 2
  )
    return false;
  return exact || (author && titleSimilarity(q.title, p.title) >= 0.9);
}
function proceedings(html: string, url: string): Publication {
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
  const source = sites[safeURL(url)!.hostname];
  const venue =
    meta("conference_title") || meta("journal_title") || meta("inbook_title");
  return {
    source,
    title: meta("title"),
    authors: Array.from(
      doc.querySelectorAll('meta[name="citation_author"]'),
      (m) => (m as Element).getAttribute("content") || "",
    ),
    venue: bib("booktitle") || venue,
    conferenceName:
      meta("conference_title") || (source === "NeurIPS" ? "NeurIPS" : ""),
    doi: cleanDOI(meta("doi")),
    date: meta("publication_date").replaceAll("/", "-"),
    volume: meta("volume") || bib("volume"),
    publisher: meta("publisher") || bib("publisher"),
    pages: pages(meta("firstpage"), meta("lastpage")),
    url,
  };
}
interface Alex {
  title: string;
  type: string;
  publication_year: number;
  doi?: string;
  authorships?: { author?: { display_name: string } }[];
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
interface Cross {
  type: string;
  title?: string[];
  DOI?: string;
  author?: { given?: string; family?: string; name?: string }[];
  published?: { "date-parts"?: number[][] };
  "container-title"?: string[];
  event?: { name: string };
  publisher?: string;
  volume?: string;
  issue?: string;
  page?: string;
}
function cross(w: Cross): Publication {
  return {
    title: w.title?.[0] || "",
    source: "Crossref",
    authors:
      w.author?.map(
        (a) => a.name || [a.given, a.family].filter(Boolean).join(" "),
      ) || [],
    doi: cleanDOI(w.DOI),
    venue: w["container-title"]?.[0] || w.event?.name || "",
    date:
      w.published?.["date-parts"]?.[0]
        ?.map((n) => String(n).padStart(2, "0"))
        .join("-") || "",
    publisher: w.publisher,
    pages: w.page,
    volume: w.volume,
    issue: w.issue,
    conferenceName: w.event?.name,
  };
}
export async function lookup(q: Query, get: Get) {
  const failures: string[] = [];
  const attempt = async <T>(
    source: string,
    fn: () => Promise<T>,
  ): Promise<T | undefined> => {
    try {
      return await fn();
    } catch {
      failures.push(source);
      return undefined;
    }
  };
  const direct = async (url: string) =>
    attempt(sites[safeURL(url)!.hostname], async () => {
      const p = proceedings((await get(url)) || "", url);
      if (!p.title) throw Error();
      return matches(q, p) ? p : undefined;
    });
  const link = q.conference && official(q.url);
  const doi = cleanDOI(q.doi);
  const kind = q.conference ? "proceedings-article" : "journal-article";
  const base = "https://api.crossref.org/works";
  const search = async (suffix: string) =>
    (await attempt("Crossref", async () => {
      const { message } = JSON.parse((await get(base + suffix)) || "{}");
      const records: Cross[] = message.items || [message];
      return records
        .filter((w) => w.type === kind)
        .map(cross)
        .filter((p) => matches(q, p));
    })) || [];
  const directPage = link ? await direct(link) : undefined;
  if (directPage) return { works: [directPage], failures };
  if (doi) {
    const hit = await search("/" + encodeURIComponent(doi));
    if (hit.length) return { works: hit, failures };
  }
  const title = encodeURIComponent(q.title);
  const alex =
    (await attempt("OpenAlex", async () => {
      const data = JSON.parse(
        (await get(
          "https://api.openalex.org/works?filter=title.search:" +
            title +
            "&per_page=10",
        )) || "{}",
      );
      const hits: Publication[] = [];
      for (const w of data.results as Alex[]) {
        const loc = w.primary_location;
        if (
          !loc?.source?.display_name ||
          loc.source.type === "repository" ||
          /arxiv|biorxiv|medrxiv/i.test(loc.source.display_name)
        )
          continue;
        if (
          q.conference
            ? w.type !== "conference-paper" && loc.source.type !== "conference"
            : !["article", "journal-article"].includes(w.type) ||
              loc.source.type === "conference"
        )
          continue;
        const u = safeURL(loc.landing_page_url || "");
        const forum =
          u?.hostname === "openreview.net" ? u.searchParams.get("id") : null;
        const p: Publication = {
          source: "OpenAlex",
          title: w.title,
          authors:
            w.authorships?.map((a) => a.author?.display_name || "") || [],
          venue: loc.source.display_name,
          conferenceName: q.conference ? loc.source.display_name : "",
          date: String(w.publication_year || ""),
          doi: cleanDOI(w.doi),
          url: forum
            ? "https://openreview.net/forum?id=" + encodeURIComponent(forum)
            : official(loc.landing_page_url || ""),
          volume: w.biblio?.volume,
          issue: w.biblio?.issue,
          pages: pages(w.biblio?.first_page, w.biblio?.last_page),
        };
        if (matches(q, p)) hits.push(p);
      }
      return hits;
    })) || [];
  const works: Publication[] = [];
  for (const p of alex.slice(0, 3)) {
    const url = official(p.url || "");
    const page = url && url !== link ? await direct(url) : undefined;
    if (page) {
      for (const [key, value] of Object.entries(page))
        if (value) Object.assign(p, { [key]: value });
      p.source = page.source + " + OpenAlex";
    }
    works.push(p);
  }
  if (!works.length)
    works.push(
      ...(await search(
        "?filter=type:" +
          kind +
          "&rows=20&query.title=" +
          title +
          (q.surname ? "&query.author=" + encodeURIComponent(q.surname) : ""),
      )),
    );
  works.sort(
    (a, b) =>
      titleSimilarity(q.title, b.title) - titleSimilarity(q.title, a.title),
  );
  return { works, failures };
}
