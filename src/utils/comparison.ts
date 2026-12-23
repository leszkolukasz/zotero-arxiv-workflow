export type Change = [string, string, string];
export function add(parent: Element, tag: string, text = "", cls = "") {
  const el = parent.ownerDocument!.createElementNS(
    "http://www.w3.org/1999/xhtml",
    tag,
  ) as HTMLElement;
  el.textContent = text;
  if (cls) el.className = cls;
  parent.appendChild(el);
  return el;
}
function display(key: string, value: string) {
  if (key === "creators" && value.startsWith("[")) {
    try {
      const creators = JSON.parse(value);
      if (Array.isArray(creators))
        return (
          creators
            .map(
              (c) =>
                [c.firstName, c.lastName].filter(Boolean).join(" ") ||
                c.name ||
                "—",
            )
            .join(", ") || "—"
        );
    } catch {
      return value;
    }
  }
  if (key === "itemType")
    return (
      (
        {
          preprint: "Preprint",
          conferencePaper: "Artykuł konferencyjny",
          journalArticle: "Artykuł w czasopiśmie",
        } as Record<string, string>
      )[value] || value
    );
  return value || "—";
}
export function comparison(
  parent: Element,
  changes: Change[],
  editable = false,
) {
  const table = add(parent, "div", "", "table");
  const header = add(table, "div", "", "line columns");
  for (const s of [
    "",
    "Pole",
    editable ? "Teraz w Zotero" : "Przed zmianą",
    "",
    editable ? "Po zapisie" : "Zapisano",
  ])
    add(header, "span", s);
  const boxes: HTMLInputElement[] = [];
  for (const [key, old, value] of changes) {
    const row = add(table, editable ? "label" : "div", "", "line");
    if (editable) {
      const box = add(row, "input") as HTMLInputElement;
      box.type = "checkbox";
      box.checked = true;
      boxes.push(box);
    } else add(row, "span", "✓", "tick");
    for (const s of [
      labels[key] || key,
      display(key, old),
      "→",
      display(key, value),
    ])
      add(row, "span", s);
  }
  return boxes;
}
const labels: Record<string, string> = {
  title: "Tytuł",
  creators: "Autorzy",
  itemType: "Typ wpisu",
  abstractNote: "Abstrakt",
  dateAdded: "Data dodania",
  url: "URL",
  language: "Język",
  extra: "Dodatkowe",
  publisher: "Wydawca",
  conferenceName: "Konferencja",
  proceedingsTitle: "Materiały konferencyjne",
  publicationTitle: "Czasopismo",
  date: "Data",
  volume: "Tom",
  issue: "Numer",
  pages: "Strony",
};
