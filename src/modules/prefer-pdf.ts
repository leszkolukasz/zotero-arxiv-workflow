import { config } from "../../package.json";
import { getPref } from "../utils/prefs";
import { identify } from "./versions/names";

function pref(parent: Zotero.Item) {
  return (
    config.prefsPrefix + ".pdf.override." + parent.libraryID + "." + parent.key
  );
}
function pinned(parent: Zotero.Item) {
  return Zotero.Prefs.get(pref(parent), true);
}
function rank(a: Zotero.Item, mode: string) {
  const title = String(a.getField("title"));
  const file = a.attachmentFilename || "";
  if (
    /^(supplement(ary)?\b|supporting information\b)|\(supplement(ary)?\b/i.test(
      title,
    ) ||
    /\(supplement(ary)?\b/i.test(file)
  )
    return -1;
  const published = /\(Published(?: - [^)]*)?\)/i;
  const found = identify(
    "",
    String(a.getField("url")),
    a.getTags().map((t) => t.tag),
    published.test(title) || published.test(file)
      ? "Published"
      : title.replace(/^.*\(arXiv v(\d+)\).*$/i, "arXiv v$1"),
    file.replace(/ \[\w+\]\.pdf$/i, ".pdf"),
  );
  if (mode === "arxiv" && found.kind === "arxiv") return Number(found.detail);
  if (mode === "published" && found.kind === "published") return 1;
  return 0;
}
function order(parent: Zotero.Item, list: Zotero.Item[]) {
  const pdfs = list.filter((a) => a.isPDFAttachment());
  const key = pinned(parent);
  let best = key ? pdfs.find((a) => a.key === key) : undefined;
  if (key && !best) Zotero.Prefs.clear(pref(parent), true);
  const mode = getPref("pdf.mode");
  if (!best && mode !== "zotero" && pdfs.length > 1) {
    let high = -Infinity;
    for (const a of pdfs) {
      const score = rank(a, mode);
      if (score > high) {
        high = score;
        best = a;
      }
    }
  }
  return best && best !== list[0]
    ? [best, ...list.filter((a) => a !== best)]
    : list;
}
export class PreferPDF {
  static install() {
    // getBestAttachment() delegates to this ordered list. Keep the native
    // filtering and tie order, and cooperate with other plugin wrappers.
    const proto = Zotero.Item.prototype;
    const original = proto.getBestAttachments;
    let active = true;
    async function wrapped(this: Zotero.Item) {
      const list = await original.call(this);
      if (!active) return list;
      try {
        return order(this, list);
      } catch (e) {
        Zotero.logError(e as Error);
        return list;
      }
    }
    proto.getBestAttachments = wrapped;
    return () => {
      active = false;
      if (proto.getBestAttachments === wrapped)
        proto.getBestAttachments = original;
    };
  }
  static menuItem(
    reset = false,
  ): _ZoteroTypes.MenuManager.LibraryMenuOptions["menus"][number] {
    const selection = () =>
      Zotero.getActiveZoteroPane()?.getSelectedItems() || [];
    return {
      menuType: "menuitem",
      l10nID:
        config.addonRef + (reset ? "-menuitem-reset-pdf" : "-menuitem-prefer"),
      onCommand: async () => {
        const items = selection();
        if (!PreferPDF.canPrefer(items)) return;
        if (reset) PreferPDF.reset(items[0]);
        else await PreferPDF.prefer(items[0]);
      },
      onShowing: (_ev, { setVisible }) => {
        const items = selection();
        if (!PreferPDF.canPrefer(items)) return setVisible(false);
        const key = pinned(items[0].parentItem!);
        setVisible(reset ? !!key : key !== items[0].key);
      },
    };
  }
  static canPrefer(items: Zotero.Item[] | undefined) {
    return Boolean(
      items?.length === 1 &&
      items[0].isPDFAttachment() &&
      items[0].parentItem &&
      items[0].attachmentLinkMode !== Zotero.Attachments.LINK_MODE_LINKED_URL,
    );
  }
  static async prefer(a: Zotero.Item) {
    if (!PreferPDF.canPrefer([a])) return;
    const parent = a.parentItem!;
    Zotero.Prefs.set(pref(parent), a.key, true);
    parent.clearBestAttachmentState();
  }
  static reset(a: Zotero.Item) {
    const parent = a.parentItem;
    if (!parent) return;
    Zotero.Prefs.clear(pref(parent), true);
    parent.clearBestAttachmentState();
  }
}
