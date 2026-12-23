import { nameDownload } from "./versions/names";
import { config } from "../../package.json";
import { getString } from "../utils/locale";
import { catchError } from "./error";

export class UpdatePDF {
  static menuIcon = `chrome://${config.addonRef}/content/icons/favicon.svg`;

  @catchError
  static menuItem(): _ZoteroTypes.MenuManager.LibraryMenuOptions["menus"][number] {
    return {
      menuType: "menuitem",
      l10nID: `${config.addonRef}-menuitem-update-pdf`,
      onCommand: async () => {
        const journalItem = Zotero.getActiveZoteroPane()?.getSelectedItems()[0];
        if (journalItem) await UpdatePDF.update(journalItem);
      },
      onShowing: (ev, { setVisible }) => {
        const items = Zotero.getActiveZoteroPane()?.getSelectedItems();
        setVisible(
          !!items &&
            items.length === 1 &&
            items[0].itemType === "journalArticle",
        );
      },
    };
  }
  static async update(journalItem: Zotero.Item) {
    const tr = (branch: string) => getString("update-pdf-prompt", branch);
    const popupWin = new ztoolkit.ProgressWindow(
      getString("update-pdf-prompt"),
    );
    popupWin.createLine({
      icon: UpdatePDF.menuIcon,
      text: tr("download"),
      progress: 0,
    });
    popupWin.show(-1);
    let attachmentItem: Zotero.Item | false = false;
    try {
      attachmentItem = await Zotero.Attachments.addAvailableFile(
        journalItem,
        { methods: ["doi"] }, // Only download from publisher
      );
    } catch (e) {
      ztoolkit.log("Error updating PDF:", e);
    }
    if (attachmentItem) await nameDownload(journalItem, attachmentItem);
    popupWin
      .changeLine({
        text: tr(attachmentItem ? "success" : "error"),
        progress: 100,
      })
      .show(1000);
  }
}
