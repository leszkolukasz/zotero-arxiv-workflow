import { assert } from "chai";
import { PaperFinder } from "@/modules/arxiv-update/paper-finder";
import { refresh } from "@/modules/versions";
import { isTentativePaperIdentifier } from "@/types";
import { clearLibrary, setPluginPref } from "@test/helpers";
import {
  createFetcher,
  createPreprintItem,
  resetUpdateSourcePrefs,
} from "./arxiv-update/helpers";

const FLOW_TITLE = "Flow Matching for Generative Modeling";
const FLOW_RECORD = {
  type: "conference-paper",
  title: FLOW_TITLE,
  publication_year: 2023,
  doi: "https://doi.org/10.1234/iclr-flow",
  authorships: [{ author: { display_name: "Yaron Lipman" } }],
  primary_location: {
    source: {
      display_name: "International Conference on Learning Representations",
      type: "conference",
    },
    landing_page_url: "https://openreview.net/forum?id=flow",
  },
};

/** Make an async response function usable by both refresh() and PaperFinder. */
function asFetchText(fetcher: ReturnType<typeof createFetcher>["fetcher"]) {
  return async (url: string) =>
    url.includes("api.openalex.org") ||
    url.includes("api.crossref.org") ||
    url.includes("dblp.org") ||
    url.includes("ncbi.nlm.nih.gov") ||
    url.includes("semanticscholar.org")
      ? JSON.stringify(await fetcher.fetchJSON(url))
      : fetcher.fetchText(url);
}

async function flowPreprint() {
  const item = await createPreprintItem("https://arxiv.org/abs/2210.02747", {
    title: FLOW_TITLE,
    authorLastName: "Lipman",
    date: "2022",
  });
  return item;
}

describe("unified publication search", function () {
  this.timeout(30000);

  afterEach(async function () {
    resetUpdateSourcePrefs();
    await clearLibrary();
  });

  it("uses OpenAlex title search in both Find and merge and Refresh", async function () {
    setPluginPref("updateSource.doi", false);
    setPluginPref("updateSource.semanticScholar", false);
    setPluginPref("updateSource.dblp", false);
    setPluginPref("updateSource.pubmed", false);
    setPluginPref("updateSource.crossref", false);
    const item = await flowPreprint();
    const { fetcher, calls } = createFetcher({
      fetchJSON: async () => ({ results: [FLOW_RECORD] }),
    });

    const found = await new PaperFinder(item, fetcher).findPublished();
    assert.deepEqual(found, {
      doi: "10.1234/iclr-flow",
      title: "Published PDF",
    });

    let refreshed: string[] = [];
    await refresh(
      item,
      asFetchText(fetcher),
      async (_, works) => {
        refreshed = works.map((work) => work.doi);
        return [];
      },
      () => assert.fail(),
    );
    assert.deepEqual(refreshed, ["10.1234/iclr-flow"]);
    assert.isTrue(
      calls.some((call) => call.url.includes("title.search:")),
      "both commands should use the same OpenAlex title search",
    );
  });

  it("Refresh finds a publication through Semantic Scholar and skips disabled sources", async function () {
    setPluginPref("updateSource.doi", false);
    setPluginPref("updateSource.openAlex", false);
    setPluginPref("updateSource.dblp", false);
    setPluginPref("updateSource.pubmed", false);
    setPluginPref("updateSource.crossref", false);
    setPluginPref("updateSource.arXiv", false);
    const title = "SOAP: Improving and Stabilizing Shampoo using Adam";
    const item = await createPreprintItem("https://arxiv.org/abs/2409.11321", {
      title,
      authorLastName: "Vyas",
      date: "2024-09-17",
    });
    const { fetcher, calls } = createFetcher({
      fetchJSON: async (url) => {
        assert.include(url, "api.semanticscholar.org");
        return {
          title,
          year: 2024,
          venue: "ICLR",
          publicationDate: "2024-05-01",
          publicationTypes: ["Conference"],
          authors: [{ name: "Nikhil Vyas" }],
          externalIds: { DOI: "10.5555/soap-s2" },
          url: "https://openreview.net/forum?id=soap",
        };
      },
    });

    let seen: { doi: string; source?: string }[] = [];
    await refresh(
      item,
      asFetchText(fetcher),
      async (_, works) => {
        seen = works;
        return [];
      },
      () => assert.fail(),
    );

    assert.deepEqual(
      seen.map((work) => work.doi),
      ["10.5555/soap-s2"],
    );
    assert.include(seen[0].source, "Semantic Scholar");
    assert.deepEqual(
      calls.map((call) => new URL(call.url).hostname),
      ["api.semanticscholar.org"],
    );
  });

  it("Refresh finds a publication through PubMed and skips disabled sources", async function () {
    setPluginPref("updateSource.doi", false);
    setPluginPref("updateSource.openAlex", false);
    setPluginPref("updateSource.semanticScholar", false);
    setPluginPref("updateSource.dblp", false);
    setPluginPref("updateSource.crossref", false);
    setPluginPref("updateSource.arXiv", false);
    const title = "Attention Is All You Need";
    const item = await createPreprintItem("https://arxiv.org/abs/1706.03762", {
      title,
      authorLastName: "Vaswani",
      date: "2017",
    });
    const { fetcher, calls } = createFetcher({
      fetchJSON: async (url) => {
        if (url.includes("esearch"))
          return { esearchresult: { idlist: ["1"] } };
        assert.include(url, "esummary");
        return {
          result: {
            "1": {
              title: `${title}.`,
              pubdate: "2017 Jun",
              fulljournalname: "Nature",
              authors: [{ name: "Ashish Vaswani" }],
              articleids: [{ idtype: "doi", value: "10.5555/attention" }],
              volume: "1",
              issue: "2",
              pages: "3-4",
            },
          },
        };
      },
    });

    let seen: { doi: string; venue: string }[] = [];
    await refresh(
      item,
      asFetchText(fetcher),
      async (_, works) => {
        seen = works;
        return [];
      },
      () => assert.fail(),
    );

    assert.deepEqual(
      seen.map((work) => work.doi),
      ["10.5555/attention"],
    );
    assert.equal(seen[0].venue, "Nature");
    assert.deepEqual(
      calls.map((call) => new URL(call.url).hostname),
      ["eutils.ncbi.nlm.nih.gov", "eutils.ncbi.nlm.nih.gov"],
    );
  });

  it("Find and merge rejects an exact title by a different first author", async function () {
    setPluginPref("updateSource.doi", false);
    setPluginPref("updateSource.openAlex", false);
    setPluginPref("updateSource.semanticScholar", false);
    setPluginPref("updateSource.pubmed", false);
    setPluginPref("updateSource.crossref", false);
    setPluginPref("updateSource.arXiv", false);
    const item = await createPreprintItem("https://arxiv.org/abs/1706.03762", {
      title: "Attention Is All You Need",
      authorLastName: "Vaswani",
      date: "2017",
    });
    const { fetcher } = createFetcher({
      fetchJSON: async () => ({
        result: {
          hits: {
            hit: [
              {
                info: {
                  key: "conf/nips/Wrong17",
                  title: "Attention Is All You Need.",
                  venue: "NeurIPS",
                  year: "2017",
                  doi: "10.5555/wrong-author",
                  authors: { author: { text: "Andrew Ng" } },
                },
              },
            ],
          },
        },
      }),
    });

    assert.isUndefined(
      await new PaperFinder(item, fetcher).findPublished(),
      "exact titles must still pass first-author verification",
    );
  });

  it("Find and merge surfaces a fuzzy OpenAlex match for confirmation", async function () {
    setPluginPref("updateSource.doi", false);
    setPluginPref("updateSource.semanticScholar", false);
    setPluginPref("updateSource.dblp", false);
    setPluginPref("updateSource.pubmed", false);
    setPluginPref("updateSource.crossref", false);
    const item = await flowPreprint();
    const { fetcher } = createFetcher({
      fetchJSON: async () => ({
        results: [
          {
            ...FLOW_RECORD,
            title: "Flow Matching for Generative Modeling with Extensions",
          },
        ],
      }),
    });

    const found = await new PaperFinder(item, fetcher).findPublished();
    assert.isTrue(isTentativePaperIdentifier(found));
    assert.equal(found?.doi, "10.1234/iclr-flow");
  });
});
