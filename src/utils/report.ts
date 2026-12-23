import { config } from "../../package.json";
import { add, comparison, type Change } from "./comparison";
let viewer: Window | null = null;
type Entry = { title: string; body: string; changes: Change[] };
export function renderReport(d: Document, entry: Entry) {
  const rows = d.getElementById("rows")!;
  const section = add(rows, "section");
  rows.prepend(section);
  d.getElementById("heading")!.textContent = entry.title;
  d.getElementById("source")!.textContent = entry.changes.length
    ? "Liczba zmienionych pól • " + entry.changes.length
    : "";
  add(section, "h2", entry.title);
  add(section, "p", entry.body, "summary");
  if (entry.changes.length) comparison(section, entry.changes);
  rows.scrollTop = 0;
}
let pending: Entry[] = [];
export function report(title: string, body: string, changes: Change[] = []) {
  const main = Zotero.getMainWindow();
  if (!addon.data.initialized || !main) return;
  const entry = { title, body, changes };
  if (viewer && !viewer.closed) {
    if (viewer.document.getElementById("rows"))
      renderReport(viewer.document, entry);
    else pending.push(entry);
    viewer.focus();
    return;
  }
  pending = [entry];
  const w = main.openDialog(
    "chrome://" + config.addonRef + "/content/report.xhtml",
    "_blank",
    "chrome,centerscreen,resizable",
  );
  viewer = w;
  w?.addEventListener(
    "load",
    () => {
      const d = w.document;
      d.getElementById("close")!.addEventListener("click", () => w.close());
      w.addEventListener("keydown", (ev) => {
        if ((ev as KeyboardEvent).key === "Escape") w.close();
      });
      for (const row of pending.splice(0)) renderReport(d, row);
    },
    { once: true },
  );
}
export function closeReport() {
  viewer?.close();
  viewer = null;
  pending = [];
}
