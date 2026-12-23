import { config } from "../../../package.json";
export type Candidate = {
  title: string;
  authors: string;
  venue: string;
  year: string;
  doi: string;
  changes: [string, string, string][];
};
const labels: Record<string, string> = {
  title: "Tytuł",
  publisher: "Wydawca",
  conferenceName: "Konferencja",
  proceedingsTitle: "Materiały konferencyjne",
  publicationTitle: "Czasopismo",
  date: "Data",
  volume: "Tom",
  issue: "Numer",
  pages: "Strony",
};
export const reviews = new Set<Window>();
export function review(
  source: string,
  candidates: Candidate[],
): Promise<[string, string][]> {
  const w = Zotero.getMainWindow()?.openDialog(
    "chrome://" + config.addonRef + "/content/publications.xhtml",
    "_blank",
    "chrome,centerscreen,resizable",
  );
  if (!w)
    throw Error("Nie udało się otworzyć podglądu Crossref. Spróbuj ponownie.");
  reviews.add(w);
  return new Promise((resolve) => {
    const cancel = () => {
      reviews.delete(w);
      resolve([]);
    };
    w.addEventListener(
      "load",
      () => {
        const d = w.document;
        w.addEventListener("unload", cancel, { once: true });
        const get = (id: string) => d.getElementById(id) as HTMLElement;
        function add(parent: Element, tag: string, text = "") {
          const el = d.createElementNS(
            "http://www.w3.org/1999/xhtml",
            tag,
          ) as HTMLElement;
          el.textContent = text;
          parent.appendChild(el);
          return el;
        }
        const rows = get("rows"),
          back = get("back"),
          save = get("save") as HTMLButtonElement;
        get("source").textContent = "Twój wpis w Zotero • " + source;
        get("cancel").onclick = () => w!.close();
        w.addEventListener("keydown", (e) => {
          if ((e as KeyboardEvent).key === "Escape") w!.close();
        });
        function list() {
          rows.replaceChildren();
          get("heading").textContent =
            "Która publikacja odpowiada Twojemu wpisowi?";
          get("hint").textContent =
            "Porównaj autorów, miejsce publikacji i rok. Kliknij „Porównaj zmiany” przy właściwej pracy. Jeśli żadna nie pasuje, anuluj. Na tym etapie niczego nie zapisujesz.";
          back.hidden = save.hidden = true;
          for (const c of candidates) {
            const card = add(rows, "article");
            add(card, "strong", c.title);
            add(card, "p", c.authors);
            add(card, "p", c.venue + " • " + c.year);
            add(card, "p", "DOI • " + c.doi);
            add(card, "button", "Porównaj zmiany").onclick = () => preview(c);
          }
          rows.scrollTop = 0;
          get("cancel").focus();
        }
        function preview(c: Candidate) {
          rows.replaceChildren();
          get("heading").textContent = "Które pola chcesz zaktualizować?";
          get("hint").textContent =
            "Crossref • " +
            [c.title, c.authors, c.venue, c.year, c.doi].join(" · ") +
            (c.changes.length
              ? "\nOdznacz pola, które chcesz zachować. Pliki PDF pozostaną bez zmian."
              : " — Brak zmian w obsługiwanych polach.");
          back.hidden = candidates.length === 1;
          back.onclick = list;
          save.hidden = !c.changes.length;
          const header = add(rows, "div");
          header.className = "columns";
          for (const text of ["", "Pole", "Teraz w Zotero", "Po zapisie"])
            add(header, "span", text);
          const boxes = c.changes.map(([key, old, value]) => {
            const row = add(rows, "label");
            const input = add(row, "input") as HTMLInputElement;
            input.type = "checkbox";
            input.checked = true;
            input.onchange = () => {
              save.disabled = !boxes.some((b) => b.checked);
            };
            for (const text of [labels[key] || key, old || "—", value])
              add(row, "span", text);
            return input;
          });
          save.disabled = false;
          save.onclick = () => {
            const chosen = c.changes
              .filter((_, i) => boxes[i].checked)
              .map(([k, , v]): [string, string] => [k, v]);
            if (!chosen.length) return;
            resolve(chosen);
            w!.close();
          };
          rows.scrollTop = 0;
          get("cancel").focus();
        }
        if (candidates.length === 1) preview(candidates[0]);
        else list();
      },
      { once: true },
    );
  });
}
