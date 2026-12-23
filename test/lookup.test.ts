import { assert } from "chai";
import { lookup } from "@/modules/versions/lookup";
import { refresh } from "@/modules/versions";
const query = {
  title: "Flow Matching for Generative Modeling",
  surname: "Lipman",
  year: 2022,
  conference: true,
  doi: "10.48550/arXiv.2210.02747",
  url: "",
};
const record = {
  type: "conference-paper",
  publication_year: 2023,
  doi: "https://doi.org/10.48550/arxiv.2210.02747",
  title: query.title,
  primary_location: {
    source: {
      display_name: "International Conference on Learning Representations",
      type: "conference",
    },
    landing_page_url: "https://openreview.net/forum?id=PqvMRDCJT9t",
  },
  authorships: [{ author: { display_name: "Yaron Lipman" } }],
};

describe("publication lookup", function () {
  it("finds the ICLR version of Flow Matching, excluding homonyms and arXiv DOIs", async function () {
    const item = new Zotero.Item("conferencePaper");
    item.setField("title", query.title);
    item.setField("DOI", query.doi);
    item.setField("date", "2022");
    item.setCreators([
      {
        creatorTypeID: Zotero.CreatorTypes.getID("author"),
        firstName: "Yaron",
        lastName: "Lipman",
      },
    ]);
    await item.saveTx();
    try {
      let shown = false;
      await refresh(
        item,
        async () =>
          JSON.stringify({
            results: [
              {
                ...record,
                title:
                  "Fisher Flow Matching for Generative Modeling over Discrete Data",
              },
              {
                ...record,
                authorships: [{ author: { display_name: "Oscar Davis" } }],
              },
              { ...record, publication_year: 2012 },
              record,
            ],
          }),
        async (_, works) => {
          shown = true;
          assert.lengthOf(works, 1);
          const fields = Object.fromEntries(
            works[0].changes.map(([k, , v]) => [k, v]),
          );
          assert.equal(fields.date, "2023");
          assert.equal(fields.url, record.primary_location.landing_page_url);
          assert.equal(
            fields.conferenceName,
            record.primary_location.source.display_name,
          );
          assert.notProperty(fields, "DOI");
          return [];
        },
        () => assert.fail(),
      );
      assert.isTrue(shown);
      assert.equal(item.getField("date"), "2022");
    } finally {
      await item.eraseTx();
    }
  });

  it("recovers from a bad DOI and unavailable OpenAlex", async function () {
    const { works, failures } = await lookup(
      { ...query, doi: "10.1234/incorrect" },
      async (url) => {
        if (!url.includes("query.title")) throw Error();
        return JSON.stringify({
          message: {
            items: [
              {
                type: "proceedings-article",
                title: [query.title],
                DOI: "10.1234/example",
                author: [{ family: "Lipman" }],
              },
            ],
          },
        });
      },
    );
    assert.lengthOf(works, 1);
    assert.include(failures, "OpenAlex");
  });

  it("reads official metadata before using title search", async function () {
    const { works } = await lookup(
      { ...query, url: "https://proceedings.mlr.press/v1/example.html" },
      async () =>
        '<meta name="citation_title" content="' +
        query.title +
        '"><meta name="citation_firstpage" content="23"><meta name="citation_lastpage" content="42"><body><pre>volume = {42},</pre></body>',
    );
    assert.equal(works[0].pages, "23-42");
    assert.equal(works[0].volume, "42");
  });
});
