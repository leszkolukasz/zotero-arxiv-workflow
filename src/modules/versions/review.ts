import { add, comparison } from "../../utils/comparison";
import { config } from "../../../package.json";
export type Candidate = {
  title: string;
  authors: string;
  venue: string;
  year: string;
  doi: string;
  source?: string;
  url?: string;
  changes: [string, string, string][];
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
    throw Error(
      "Nie udało się otworzyć podglądu publikacji. Spróbuj ponownie.",
    );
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
          get("count").textContent = "";
          get("heading").textContent =
            "Która publikacja odpowiada Twojemu wpisowi?";
          get("hint").textContent =
            "Porównaj autorów, rok i miejsce publikacji. Wybierz „Porównaj zmiany”, aby sprawdzić wynik bez zapisywania.";
          back.hidden = save.hidden = true;
          for (const c of candidates) {
            const card = add(rows, "article");
            add(card, "strong", c.title);
            add(card, "p", c.authors);
            add(card, "p", c.venue + " • " + c.year);
            add(
              card,
              "p",
              [c.source, c.doi && "DOI " + c.doi, c.url]
                .filter(Boolean)
                .join(" · "),
            );
            add(card, "button", "Porównaj zmiany").onclick = () => preview(c);
          }
          rows.scrollTop = 0;
          get("cancel").focus();
        }
        function preview(c: Candidate) {
          rows.replaceChildren();
          get("heading").textContent = "Które pola chcesz zaktualizować?";
          const hint = get("hint");
          hint.replaceChildren();
          add(hint, "b", c.title);
          add(
            hint,
            "small",
            [
              c.source,
              c.authors,
              c.venue,
              c.year,
              c.doi && "DOI " + c.doi,
              c.url,
            ]
              .filter(Boolean)
              .join(" · "),
          );
          add(
            hint,
            "span",
            c.changes.length
              ? "Odznacz pola, które chcesz zachować. Pliki PDF pozostaną bez zmian."
              : "Brak zmian w obsługiwanych polach.",
          );
          back.hidden = candidates.length === 1;
          back.onclick = list;
          save.hidden = !c.changes.length;
          const boxes = c.changes.length
            ? comparison(rows, c.changes, true)
            : [];
          if (c.changes.some(([k]) => k === "itemType")) {
            add(
              hint,
              "span",
              "Zmiana typu wpisu i zachowanie danych preprintu w polu Extra są wymagane. Autorzy i załączniki pozostaną bez zmian.",
            );
            boxes.forEach((box, i) => {
              const [key, old] = c.changes[i];
              box.disabled =
                ["itemType", "extra"].includes(key) ||
                (key === "DOI" && /10\.48550\//i.test(old));
            });
          }
          const update = () => {
            const n = boxes.filter((b) => b.checked).length;
            save.disabled = !n;
            get("count").textContent = boxes.length
              ? "Wybrano " + n + " z " + boxes.length
              : "";
          };
          for (const box of boxes) box.onchange = update;
          update();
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
