import { config } from "../../package.json";
const win = () => Zotero.getMainWindow()!;
let viewer: Window | null = null;
let reports = { title: "", body: "" };
export function report(title: string, body: string) {
  if (!addon.data.initialized || !win()) return;
  if (viewer && !viewer.closed) {
    reports.body = title + "\n" + body + "\n\n————\n" + reports.body;
    const box = viewer.document.querySelector("textarea");
    if (box) {
      box.value = reports.body;
      box.scrollTop = 0;
      viewer.document.title = title;
    }
    viewer.focus();
    return;
  }
  reports = { title, body };
  viewer = win().openDialog(
    "chrome://" + config.addonRef + "/content/report.xhtml",
    "_blank",
    "chrome,centerscreen,resizable",
    reports,
  );
}
export function closeReport() {
  viewer?.close();
  viewer = null;
}
