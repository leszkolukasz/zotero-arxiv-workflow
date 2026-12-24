import { assert } from "chai";
import type Addon from "@/addon";
import { PreferPDF } from "@/modules/prefer-pdf";
import {
  setPluginPref,
  clearPluginPref,
  clearLibrary,
  createPDFAttachment,
  getPlugin,
} from "./helpers";

describe("prefer PDF", function () {
  let plugin: Addon;

  this.timeout(30000);

  before(function () {
    plugin = getPlugin();
    assert.isDefined(plugin, "Plugin should be initialized");
  });

  afterEach(async function () {
    clearPluginPref("pdf.mode");
    await clearLibrary();
  });

  it("should make the selected PDF the preferred attachment", async function () {
    const parentItem = new Zotero.Item("journalArticle");
    parentItem.setField("title", "Preferred PDF test");
    parentItem.setField("url", "https://example.com/article");
    await parentItem.saveTx();

    const olderPDF = await createPDFAttachment(parentItem, {
      path: "/tmp/older.pdf",
      title: "Older PDF",
      url: "https://example.com/older.pdf",
    });
    const selectedPDF = await createPDFAttachment(parentItem, {
      path: "/tmp/newer.pdf",
      title: "Newer PDF",
      url: "https://example.com/newer.pdf",
    });

    assert.isTrue(olderPDF.isPDFAttachment());
    assert.isTrue(selectedPDF.isPDFAttachment());

    olderPDF.dateAdded = new Date("2024-01-01T00:00:00.000Z").toISOString();
    await olderPDF.saveTx();
    selectedPDF.dateAdded = new Date("2024-01-02T00:00:00.000Z").toISOString();
    await selectedPDF.saveTx();

    const before = selectedPDF.toJSON();
    setPluginPref("pdf.mode", "zotero");
    assert.equal(await parentItem.getBestAttachment(), olderPDF);
    await plugin.api.preferPDF(selectedPDF);
    assert.equal(await parentItem.getBestAttachment(), selectedPDF);
    assert.deepEqual(selectedPDF.toJSON(), before);
    plugin.api.resetPDF(selectedPDF);
    assert.equal(await parentItem.getBestAttachment(), olderPDF);
  });

  it("uses numeric versions and respects pins across downloads, reset and trash", async function () {
    const parent = new Zotero.Item("conferencePaper");
    await parent.saveTx();
    const add = (name: string) =>
      createPDFAttachment(parent, {
        path: "/tmp/" + name + ".pdf",
        title: name,
        url: "https://example.com/" + encodeURIComponent(name),
      });
    const supplement = await add("Supplement - ICLR");
    const pub = await add("Paper (Published - ICLR 2023)");
    await add("arXiv v2");
    const latest = await add("Paper (arXiv v10)");
    setPluginPref("pdf.mode", "arxiv");
    assert.equal(await parent.getBestAttachment(), latest);
    setPluginPref("pdf.mode", "published");
    assert.equal(await parent.getBestAttachment(), pub);
    setPluginPref("pdf.mode", "arxiv");
    await plugin.api.preferPDF(pub);
    const next = await add("arXiv v11");
    assert.equal(await parent.getBestAttachment(), pub);
    plugin.api.resetPDF(pub);
    assert.equal(await parent.getBestAttachment(), next);
    await plugin.api.preferPDF(pub);
    await Zotero.Items.trashTx(pub.id);
    assert.equal(await parent.getBestAttachment(), next);
    assert.include(await parent.getBestAttachments(), supplement);
  });

  it("should reject standalone PDFs in canPrefer and no-op in prefer", async function () {
    const parentItem = new Zotero.Item("journalArticle");
    parentItem.setField("title", "Parent article");
    await parentItem.saveTx();

    const childPDF = await createPDFAttachment(parentItem, {
      path: "/tmp/child.pdf",
      title: "Child PDF",
      url: "https://example.com/child.pdf",
    });

    const standalone = new Zotero.Item("attachment");
    standalone.libraryID = Zotero.Libraries.userLibraryID;
    standalone.attachmentLinkMode = Zotero.Attachments.LINK_MODE_LINKED_FILE;
    standalone.attachmentContentType = "application/pdf";
    standalone.attachmentPath = "/tmp/standalone.pdf";
    standalone.setField("title", "Standalone PDF");
    await standalone.saveTx();

    assert.isTrue(PreferPDF.canPrefer([childPDF]));
    assert.isFalse(PreferPDF.canPrefer([standalone]));
    assert.isFalse(PreferPDF.canPrefer([]));

    await plugin.api.preferPDF(standalone);
  });
});
