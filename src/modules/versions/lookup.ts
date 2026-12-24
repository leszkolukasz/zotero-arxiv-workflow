import type { Fetcher } from "../arxiv-update/fetcher";
import {
  fetcherFromGet,
  findPublications,
  type Publication,
  type PublicationQuery,
} from "../publication-lookup";

export type Query = {
  title: string;
  surname: string;
  doi: string;
  url: string;
  year: number;
  conference: boolean;
  preprint?: boolean;
};

export type { Publication };

function queryFromLegacy(q: Query): PublicationQuery {
  return {
    title: q.title,
    surname: q.surname,
    doi: q.doi,
    url: q.url,
    year: q.year,
    kind: q.preprint
      ? "preprint"
      : q.conference
        ? "conferencePaper"
        : "journalArticle",
  };
}

/**
 * Compatibility entry point for callers/tests that pass a plain URL getter.
 * Both this path and the update pipeline execute the same shared lookup.
 */
export async function lookup(
  q: Query,
  get: (url: string) => Promise<string | null>,
) {
  const { candidates, failures } = await findPublications(
    queryFromLegacy(q),
    fetcherFromGet(get) as Fetcher,
    { enrich: true },
  );
  return {
    works: candidates.map((candidate) => candidate.publication),
    failures,
  };
}
