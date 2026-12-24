import { assert } from "chai";

describe("workflow menu", function () {
  for (const [type, expected] of [
    ["conferencePaper", ["latest", "history", "refresh"]],
    ["preprint", ["latest", "history", "refresh", "update"]],
  ] as const) {
    it(
      "groups actions for " + type + " under a single submenu",
      async function () {
        this.timeout(10000);
        const win = Zotero.getMainWindow()!;
        const pane = Zotero.getActiveZoteroPane()!;
        const item = new Zotero.Item(type);
        if (type === "preprint")
          item.setField("url", "https://arxiv.org/abs/1706.03762");
        item.setField("title", "Menu fixture");
        await item.saveTx();
        const popup = win.document.createXULElement("menupopup");
        win.document.documentElement.appendChild(popup);
        try {
          await pane.selectItem(item.id, true);
          assert.equal(pane.getSelectedItems()[0]?.id, item.id);
          Zotero.MenuManager.updateMenuPopup(popup, "main/library/item", {
            event: new win.Event("popupshowing"),
            skipGrouping: true,
          });
          const root = popup.querySelector(
            '[data-l10n-id="arxiv-workflow-workflow-menu"]',
          );
          assert.exists(root, popup.outerHTML);
          assert.isFalse(
            root!.hasAttribute("hidden") &&
              root!.getAttribute("hidden") === "true",
          );
          const sub = root!.querySelector("menupopup")!;
          sub.dispatchEvent(new win.Event("popupshowing"));
          const actions = Array.from(sub.querySelectorAll("menuitem"))
            .filter((el) => el.getAttribute("hidden") !== "true")
            .map((el) => el.getAttribute("data-l10n-id"));
          assert.deepEqual(
            actions,
            expected.map((k) => "arxiv-workflow-menuitem-" + k),
          );
        } finally {
          popup.remove();
          await item.eraseTx();
        }
      },
    );
  }
});
