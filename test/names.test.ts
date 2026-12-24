import { assert } from "chai";
import {
  names,
  identify,
  applyName,
  dialog,
  venueOf,
} from "@/modules/versions/names";
import { reviews } from "@/modules/versions/review";
import { getPref } from "@/utils/prefs";
import { createPDFAttachment, setPluginPref } from "./helpers";

describe("PDF naming", function () {
  it("distinguishes arXiv versions from the publication and never invents a number", async function () {
    const parent = new Zotero.Item("conferencePaper");
    parent.setField("title", "Flow Matching");
    parent.setField("date", "2023");
    parent.setField(
      "conferenceName",
      "International Conference on Learning Representations",
    );
    await parent.saveTx();
    try {
      assert.deepEqual(names(parent, "arxiv", "v3"), {
        title: "arXiv v3",
        file: "2023 - Flow Matching (arXiv v3).pdf",
      });
      assert.equal(
        names(parent, "published", "ICLR 2023")?.file,
        "2023 - Flow Matching (Published - ICLR 2023).pdf",
      );
      assert.equal(
        names(parent, "arxiv", "")?.file,
        "2023 - Flow Matching (arXiv).pdf",
      );
      assert.isUndefined(names(parent, "arxiv", "0"));
      assert.isUndefined(names(parent, "skip", ""));
      assert.equal(venueOf(parent), "ICLR 2023");
    } finally {
      await parent.eraseTx();
    }
  });

  it("keeps the author-year-title convention and appends the source suffix", async function () {
    const parent = new Zotero.Item("conferencePaper");
    parent.setField(
      "title",
      "code2vec Learning Distributed Representations of Code",
    );
    parent.setField("date", "2018");
    parent.setCreators([
      { firstName: "Uri", lastName: "Alon", creatorType: "author" },
      { firstName: "Meital", lastName: "Zilberstein", creatorType: "author" },
      { firstName: "Omer", lastName: "Levy", creatorType: "author" },
      { firstName: "Eran", lastName: "Yahav", creatorType: "author" },
    ]);
    await parent.saveTx();
    try {
      assert.deepEqual(names(parent, "arxiv", "v2"), {
        title: "arXiv v2",
        file: "Alon et al. - 2018 - code2vec Learning Distributed Representations of Code (arXiv v2).pdf",
      });
      assert.equal(
        names(parent, "published", "ICLR 2018")?.file,
        "Alon et al. - 2018 - code2vec Learning Distributed Representations of Code (Published - ICLR 2018).pdf",
      );
      const original = getPref("pdf.nameTemplate");
      try {
        setPluginPref("pdf.nameTemplate", '{{ title truncate="12" }}');
        assert.equal(
          names(parent, "arxiv", "2")?.file,
          "code2vec Lea (arXiv v2).pdf",
        );
      } finally {
        setPluginPref("pdf.nameTemplate", original);
      }
    } finally {
      await parent.eraseTx();
    }
  });

  it("keeps conflicting or missing evidence unselected", function () {
    assert.equal(
      identify("arXiv:2210.02747v2", "", [], "PDF", "paper.pdf").detail,
      "2",
    );
    assert.equal(
      identify("", "https://arxiv.org/pdf/2210.02747", [], "PDF", "paper.pdf")
        .kind,
      "skip",
    );
    assert.equal(
      identify(
        "arXiv:2210.02747v2",
        "",
        ["arXiv:2210.02747v1"],
        "PDF",
        "paper.pdf",
      ).kind,
      "skip",
    );
    assert.equal(
      identify("", "", [], "Supplement", "paper 1.pdf").kind,
      "skip",
    );
  });

  it("does not overwrite an existing filename or change the title on collision", async function () {
    const a = new Zotero.Item("attachment");
    a.attachmentLinkMode = Zotero.Attachments.LINK_MODE_IMPORTED_URL;
    a.attachmentPath = "storage:old.pdf";
    a.setField("title", "PDF");
    let overwrite = true;
    a.renameAttachmentFile = async (_, force) => {
      overwrite = !!force;
      return -1;
    };
    let failed = false;
    try {
      await applyName(a, { title: "arXiv v2", file: "Paper (arXiv v2).pdf" });
    } catch {
      failed = true;
    }
    assert.isTrue(failed);
    assert.isFalse(overwrite);
    assert.equal(a.getField("title"), "PDF");
  });

  it("renames a real stored file while retaining its attachment ID", async function () {
    this.timeout(10000);
    const parent = new Zotero.Item("conferencePaper");
    parent.setField("title", "Example");
    await parent.saveTx();
    const tmp = Zotero.getTempDirectory().clone();
    tmp.append("workflow-" + Zotero.Utilities.randomString(16) + ".pdf");
    try {
      await Zotero.File.putContentsAsync(tmp, "%PDF-1.4\n%%EOF");
      const a = await Zotero.Attachments.importFromFile({
        file: tmp.path,
        parentItemID: parent.id,
        contentType: "application/pdf",
      });
      const id = a.id;
      const plan = names(parent, "arxiv", "2")!;
      await applyName(a, plan);
      assert.equal(a.attachmentFilename, "Example (arXiv v2).pdf");
      assert.equal(a.getField("title"), "arXiv v2");
      assert.isTrue(await a.fileExists());
      assert.deepEqual(parent.getAttachments(), [id]);
    } finally {
      if (tmp.exists()) tmp.remove(false);
      await parent.eraseTx();
    }
  });

  it("previews linked files and cancels without changing the attachment", async function () {
    this.timeout(10000);
    const parent = new Zotero.Item("conferencePaper");
    parent.setField("title", "Flow Matching for Generative Modeling");
    await parent.saveTx();
    try {
      const a = await createPDFAttachment(parent, {
        title: "PDF",
        path: "/tmp/fixture.pdf",
        url: "",
      });
      const answer = dialog(parent, "ICLR 2023", [
        {
          a,
          old: { title: "PDF", file: "fixture.pdf" },
          kind: "skip",
          detail: "",
          evidence: "Nie rozpoznano źródła",
          missing: false,
          primary: true,
        },
      ]);
      const w = Array.from(reviews).pop()!;
      for (
        let i = 0;
        i < 100 && !w.document.querySelector(".sources button");
        i++
      )
        await Zotero.Promise.delay(35);
      const d = w.document;
      const save = d.getElementById("save") as HTMLButtonElement;
      assert.isTrue(save.disabled);
      const button = (kind: string) =>
        d.querySelector('[data-source="' + kind + '"]') as HTMLButtonElement;
      const field = d.querySelector(".controls input") as HTMLInputElement;
      button("arxiv").click();
      assert.equal(button("arxiv").getAttribute("aria-pressed"), "true");
      assert.isFalse(field.hidden);
      field.value = "3";
      field.dispatchEvent(new w.Event("input"));
      assert.include(d.querySelector(".proposed")!.textContent, "arXiv v3");
      button("skip").click();
      assert.isTrue(field.hidden);
      assert.isTrue(save.disabled);
      button("published").click();
      assert.equal(field.value, "ICLR 2023");
      button("arxiv").click();
      assert.equal(field.value, "3");
      button("published").click();
      assert.include(
        d.querySelector(".proposed")!.textContent,
        "Published - ICLR 2023",
      );
      assert.isFalse(save.disabled);
      (d.getElementById("cancel") as HTMLElement).click();
      assert.isFalse(await answer);
      assert.equal(a.getField("title"), "PDF");
    } finally {
      for (const w of reviews) w.close();
      await parent.eraseTx();
    }
  });
});
