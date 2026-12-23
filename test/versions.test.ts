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
    item.setField("title", "Old");
    item.setField("DOI", "10.1234/abc");
    await item.saveTx();
    const fake = async () =>
      JSON.stringify({
        message: {
          type: "proceedings-article",
          DOI: "10.1234/abc",
          title: ["New"],
          "container-title": ["Conf"],
          page: "1-5",
        },
      });
    let log = "";
    try {
      await refresh(
        item,
        fake,
        () => false,
        () => assert.fail(),
      );
      assert.equal(item.getField("title"), "Old");
      await refresh(
        item,
        fake,
        () => true,
        (_, v) => {
          log = v;
        },
      );
      assert.include(log, "Old → New");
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
});
