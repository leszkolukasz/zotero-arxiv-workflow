import { review, reviews, type Candidate } from "@/modules/versions/review";
import { assert } from "chai";
import { arxivRef, historyRows, diff } from "@/utils/versions";
import { refresh, versions } from "@/modules/versions";

describe("versioned papers", function () {
  it("recognizes pinned links, DOI and tags", function () {
    assert.deepEqual(arxivRef("https://arxiv.org/pdf/1706.03762v7.pdf"), {
      id: "1706.03762",
      version: 7,
    });
    assert.equal(arxivRef("arXiv:hep-th/9612115v2")?.version, 2);
    assert.equal(arxivRef("10.48550/arXiv.1706.03762")?.version, 0);
    assert.isUndefined(arxivRef("https://other.invalid/pdf/1706.03762v7"));
  });

  it("orders submission history numerically", function () {
    assert.deepEqual(
      historyRows(
        "[v1]\nMon, 12 Jun 2017 17:57:34 UTC (23 KB)\n[v10] Thu, 3 Aug 2023 00:01:02 UTC (48 KB)",
      ).map((r) => r.v),
      [10, 1],
    );
  });

  it("shows additions and removals", function () {
    return assert.equal(
      diff({ title: "A" }, { pages: "5" }),
      "title • A → —\n\npages • — → 5",
    );
  });

  it("previews, cancels and then updates a conference paper in place", async function () {
    const item = new Zotero.Item("conferencePaper");
    item.setField("title", "Example title");
    item.setField("DOI", "10.1234/abc");
    await item.saveTx();
    const fake = async () =>
      JSON.stringify({
        message: {
          type: "proceedings-article",
          DOI: "10.1234/abc",
          title: ["Example Title"],
          "container-title": ["Conf"],
          page: "1-5",
        },
      });
    let log = "";
    try {
      await refresh(
        item,
        fake,
        async () => [],
        () => assert.fail(),
      );
      assert.equal(item.getField("title"), "Example title");
      await refresh(
        item,
        fake,
        async (_, works) =>
          works[0].changes.map(([k, , v]): [string, string] => [k, v]),
        (_, v, changes) => {
          log = v + JSON.stringify(changes);
        },
      );
      assert.include(log, '["title","Example title","Example Title"]');
      assert.equal(item.getField("proceedingsTitle"), "Conf");
      assert.equal(item.getField("pages"), "1-5");
    } finally {
      await item.eraseTx();
    }
  });

  it("pins the latest PDF and skips a second import after merge", async function () {
    const parent = new Zotero.Item("conferencePaper");
    parent.setField("title", "Example");
    parent.setField("extra", "arXiv:1706.03762");
    await parent.saveTx();
    let count = 0,
      filename = "",
      message = "";
    const run = () =>
      versions(
        parent,
        false,
        async () =>
          '<div class="submission-history">[v1] Mon, 12 Jun 2017 17:57:34 UTC (1 KB) [v7] Wed, 2 Aug 2023 12:00:00 UTC (1 KB)</div>',
        async (opts) => {
          count++;
          assert.equal(opts.url, "https://arxiv.org/pdf/1706.03762v7");
          const file = new Zotero.Item("attachment");
          file.parentItemID = opts.parentItemID;
          file.attachmentLinkMode = Zotero.Attachments.LINK_MODE_IMPORTED_URL;
          file.attachmentContentType = "application/pdf";
          file.attachmentPath = "storage:example.pdf";
          file.setField("url", opts.url);
          await file.saveTx();
          file.fileExists = async () => true;
          file.renameAttachmentFile = async (name) => {
            filename = name;
            return true;
          };
          return file;
        },
        () => true,
        (title, body) => {
          message = title + " " + body;
        },
      );
    try {
      await run();
      assert.equal(filename, "Example (arXiv v7).pdf", message);
      await run();
      assert.equal(count, 1, message);
      assert.include(message, "already stored");
      assert.equal(parent.getAttachments().length, 1);
    } finally {
      await parent.eraseTx();
    }
  });

  it("opens a comparison, returns to results and saves only checked fields", async function () {
    this.timeout(15000);
    const results: Candidate[] = ["First", "Second"].map((title) => ({
      title,
      authors: "Ada Example",
      year: "2025",
      doi: "10.1234/abc",
      venue: "ICML",
      changes: [
        ["title", "Example title", title],
        ["pages", "", "10-20"],
      ],
    }));
    async function open() {
      const answer = review("Example title", results);
      const w = Array.from(reviews).pop()!;
      for (
        let i = 0;
        i < 100 && !w.document.querySelector("article button");
        i++
      )
        await Zotero.Promise.delay(40);
      const d = w.document;
      const click = (selector: string) => {
        const el = d.querySelector(selector) as HTMLElement;
        assert.exists(
          el,
          selector + " " + d.documentElement.textContent?.slice(-250),
        );
        el.click();
      };
      return { answer, d, click };
    }
    try {
      const first = await open();
      assert.isTrue(
        reviews.has(first.d.defaultView!),
        "review must stay active until cancellation",
      );
      assert.lengthOf(first.d.querySelectorAll("article"), 2);
      first.click("article:nth-child(2) button");
      assert.include(first.d.getElementById("hint")!.textContent, "Second");
      first.click("#back");
      assert.lengthOf(first.d.querySelectorAll("article"), 2);
      first.click("#cancel");
      assert.deepEqual(await first.answer, []);
      const second = await open();
      second.click("article:nth-child(2) button");
      second.click("label input");
      second.click("#save");
      assert.deepEqual(await second.answer, [["pages", "10-20"]]);
    } finally {
      for (const w of reviews) w.close();
    }
  });
});
