import { config } from "../../../package.json";
import { add, type Change } from "../../utils/comparison";
import { getPref } from "../../utils/prefs";
import { arxivRef } from "../../utils/versions";
import { report } from "../../utils/report";
import { reviews } from "./review";
type Kind = "skip" | "arxiv" | "published";
type Plan = { title: string; file: string };
export const DEFAULT_NAME_TEMPLATE =
  '{{ firstCreator suffix=" - " }}{{ year suffix=" - " }}{{ title truncate="100" }}';

function fileNameBase(parent: Zotero.Item): string {
  const fallback = parent.getField("title") || "Paper";
  if (
    !parent.libraryID ||
    typeof Zotero.Attachments?.getFileBaseNameFromItem !== "function"
  )
    return fallback;
  const template =
    String(getPref("pdf.nameTemplate") || DEFAULT_NAME_TEMPLATE).trim() ||
    DEFAULT_NAME_TEMPLATE;
  const attachments = Zotero.Attachments as unknown as {
    getFileBaseNameFromItem(
      item: Zotero.Item,
      options?: { formatString?: string } | string,
    ): string;
  };
  try {
    return (
      attachments.getFileBaseNameFromItem(parent, {
        formatString: template,
      }) || fallback
    );
  } catch (e) {
    try {
      // Older Zotero builds accepted the template as the second string arg.
      return attachments.getFileBaseNameFromItem(parent, template) || fallback;
    } catch {
      ztoolkit.log("Invalid PDF filename template:", String(e));
      return fallback;
    }
  }
}
type Row = {
  a: Zotero.Item;
  old: Plan;
  kind: Kind;
  detail: string;
  evidence: string;
  missing: boolean;
  primary: boolean;
  plan?: Plan;
};
export function venueOf(parent: Zotero.Item) {
  const full =
    parent.getField("conferenceName") ||
    parent.getField("publicationTitle") ||
    parent.getField("proceedingsTitle") ||
    "";
  const short = [
    [/International Conference on Learning Representations/i, "ICLR"],
    [/International Conference on Machine Learning/i, "ICML"],
    [/Neural Information Processing Systems/i, "NeurIPS"],
    [/Computer Vision and Pattern Recognition/i, "CVPR"],
    [/European Conference on Computer Vision/i, "ECCV"],
    [/International Conference on Computer Vision/i, "ICCV"],
  ] as const;
  const venue = short.find(([pattern]) => pattern.test(full))?.[1] || full;
  const year = parent.getField("year");
  return [venue, venue.includes(year) ? "" : year].filter(Boolean).join(" ");
}
export function names(
  parent: Zotero.Item,
  kind: Kind,
  detail: string,
): Plan | undefined {
  if (kind === "skip") return;
  detail = detail.trim();
  if (kind === "arxiv") {
    detail = detail.replace(/^v/i, "");
    if (detail && !/^[1-9]\d{0,4}$/.test(detail)) return;
  }
  const label =
    kind === "arxiv"
      ? detail
        ? "arXiv v" + detail
        : "arXiv · wersja nieznana"
      : "Published" + (detail ? " · " + detail : "");
  const suffix =
    kind === "arxiv"
      ? detail
        ? "arXiv v" + detail
        : "arXiv"
      : "Published" + (detail ? " - " + detail : "");
  // Keep the source suffix intact even on filesystems with 255-byte names.
  const limit = (s: string, n: number) => {
    let result = "";
    for (const ch of s) {
      n -= encodeURIComponent(ch).replace(/%../g, "x").length;
      if (n < 0) break;
      result += ch;
    }
    return result.trim();
  };
  const tail = " (" + limit(Zotero.File.getValidFileName(suffix), 80) + ").pdf";
  const base = Zotero.File.getValidFileName(fileNameBase(parent)) || "Paper";
  return {
    title: label,
    file:
      limit(base, 250 - encodeURIComponent(tail).replace(/%../g, "x").length) +
      tail,
  };
}
export function identify(
  stamp: string,
  url: string,
  tags: string[],
  title: string,
  file: string,
) {
  const signals = [stamp, ...tags.filter((t) => /^arxiv:/i.test(t)), url]
    .map(arxivRef)
    .filter((r) => !!r && r.version > 0);
  const ids = new Set(signals.map((r) => r!.id + "v" + r!.version));
  const published = /^Published(?: · | PDF$|$)/.test(title);
  const titleVersion = title.match(/^arxiv v(\d+)\b/i)?.[1];
  const fileVersion = file.match(/\(arxiv v(\d+)\)\.pdf$/i)?.[1];
  const previous = titleVersion || fileVersion;
  if (
    (titleVersion && fileVersion && titleVersion !== fileVersion) ||
    ids.size > 1 ||
    ((ids.size || previous) && published) ||
    (previous && ids.size && Number(previous) !== signals[0]?.version)
  )
    return {
      kind: "skip" as const,
      detail: "",
      evidence: "Sprzeczne oznaczenia. Sprawdź plik przed wyborem.",
    };
  if (ids.size)
    return {
      kind: "arxiv" as const,
      detail: String(signals[0]!.version),
      evidence:
        (stamp ? "Pierwsza strona PDF" : "Tag lub URL załącznika") +
        " · " +
        [...ids][0],
    };
  if (previous)
    return {
      kind: "arxiv" as const,
      detail: previous,
      evidence: "Numer z dotychczasowej nazwy. Sprawdź przed zapisem.",
    };
  if (published)
    return {
      kind: "published" as const,
      detail: title.split(" · ")[1] || "",
      evidence: "Dotychczasowe oznaczenie publikacji",
    };
  return {
    kind: "skip" as const,
    detail: "",
    evidence: arxivRef(url)
      ? "Adres arXiv bez potwierdzonej wersji"
      : "Nie rozpoznano źródła",
  };
}
export async function readStamp(a: Zotero.Item) {
  try {
    const text = (await Zotero.PDFWorker.getFullText(a.id, 1)).text;
    return (
      text
        .match(
          /arXiv:\s*(?:[a-z.-]+\/\d{7}|\d{4}\.\d{4,5})v\d+\s+\[[^\]]+\]/i,
        )?.[0]
        .split("[")[0]
        .trim() || ""
    );
  } catch {
    return "";
  }
}
export async function applyName(a: Zotero.Item, plan: Plan) {
  const old = a.attachmentFilename;
  const rename = old !== plan.file;
  if (rename && (await a.renameAttachmentFile(plan.file, false)) !== true)
    throw Error(
      "Nie udało się zmienić nazwy. Sprawdź, czy plik docelowy już istnieje.",
    );
  try {
    a.setField("title", plan.title);
    await a.saveTx({ notifierData: { skipRenameFile: true } });
  } catch (e) {
    if (rename) await a.renameAttachmentFile(old, false);
    await a.reload(["itemData"], true);
    throw e;
  }
}
export async function nameDownload(
  parent: Zotero.Item,
  a: Zotero.Item,
  version?: string,
) {
  if (
    !a.isPDFAttachment() ||
    !(await a.fileExists()) ||
    a.isLinkedFileAttachment()
  )
    return;
  const stamp = arxivRef(await readStamp(a));
  const v = stamp?.version || version;
  const plan = names(
    parent,
    v ? "arxiv" : "published",
    v ? String(v) : venueOf(parent),
  );
  if (!plan) return;
  try {
    await applyName(a, plan);
  } catch (e) {
    report("PDF pobrany bez zmiany nazwy", String(e));
  }
}
export async function organize(parent: Zotero.Item) {
  const rows: Row[] = [];
  const best = await parent.getBestAttachment();
  const title = parent.getField("title");
  for (const id of parent.getAttachments()) {
    const a = await Zotero.Items.getAsync(id);
    if (!a || !a.isPDFAttachment()) continue;
    const old = { title: a.getField("title"), file: a.attachmentFilename };
    const missing = !a.isEditable() || !(await a.fileExists());
    const found = identify(
      missing ? "" : await readStamp(a),
      a.getField("url"),
      a.getTags().map((t) => t.tag),
      old.title,
      old.file,
    );
    rows.push({ a, old, missing, primary: !!best && best.id === id, ...found });
  }
  if (!rows.length) return report("Brak załączników PDF", title);
  if (!(await dialog(parent, venueOf(parent), rows))) return;
  const changes: Change[] = [],
    errors: string[] = [];
  for (const { a, old, plan } of rows) {
    if (!plan) continue;
    try {
      if (
        parent.getField("title") !== title ||
        a.parentItemID !== parent.id ||
        a.deleted ||
        a.getField("title") !== old.title ||
        a.attachmentFilename !== old.file ||
        !(await a.fileExists())
      )
        throw Error("Załącznik zmienił się. Otwórz podgląd ponownie.");
      await applyName(a, plan);
      if (old.title !== plan.title)
        changes.push(["Tytuł PDF", old.title, plan.title]);
      if (old.file !== plan.file) changes.push(["Plik", old.file, plan.file]);
    } catch (e) {
      errors.push(old.file + " • " + String(e));
    }
  }
  report(
    errors.length ? "Sprawdź pominięte pliki" : "Uporządkowano nazwy PDF",
    [title, ...errors].join("\n"),
    changes,
  );
}
export function dialog(
  parent: Zotero.Item,
  venue: string,
  rows: Row[],
): Promise<boolean> {
  const title = parent.getField("title");
  const w = Zotero.getMainWindow()!.openDialog(
    "chrome://" + config.addonRef + "/content/names.xhtml",
    "_blank",
    "chrome,centerscreen,resizable",
  );
  if (!w) return Promise.resolve(false);
  reviews.add(w);
  return new Promise((resolve) =>
    w.addEventListener(
      "load",
      () => {
        w.addEventListener(
          "unload",
          () => {
            reviews.delete(w);
            resolve(false);
          },
          { once: true },
        );
        const d = w.document;
        const get = (id: string) => d.getElementById(id) as HTMLElement;
        get("source").textContent = title;
        const save = get("save") as HTMLButtonElement;
        get("cancel").onclick = () => w.close();
        w.addEventListener("keydown", (ev) => {
          if ((ev as KeyboardEvent).key === "Escape") w.close();
        });
        const count = () => {
          const n = rows.filter((r) => r.plan).length;
          save.disabled = !n || !!d.querySelector('[aria-invalid="true"]');
          get("count").textContent = "Do zmiany • " + n + " z " + rows.length;
        };
        for (const row of rows) {
          const card = add(get("rows"), "article");
          add(
            card,
            "strong",
            row.old.title + (row.primary ? "  ·  ★ domyślny" : ""),
          );
          add(
            card,
            "p",
            row.old.file +
              (row.a.isLinkedFileAttachment()
                ? "  ·  plik powiązany na dysku"
                : ""),
          );
          if (row.missing) {
            add(card, "p", "Brak lokalnego pliku lub uprawnień do edycji.");
            continue;
          }
          add(card, "p", row.evidence);
          const controls = add(card, "div", "", "controls");
          const group = add(controls, "div", "", "sources");
          group.setAttribute("role", "group");
          group.setAttribute("aria-label", "Źródło PDF: " + row.old.file);
          let kind = row.kind;
          const drafts: Record<Kind, string> = {
            skip: "",
            arxiv: row.kind === "arxiv" ? row.detail : "",
            published:
              row.kind === "published" && row.detail ? row.detail : venue,
          };
          const buttons = new Map<Kind, HTMLButtonElement>();
          for (const [key, text] of [
            ["skip", "Bez zmian"],
            ["arxiv", "arXiv"],
            ["published", "Published"],
          ] as const) {
            const button = add(group, "button", text) as HTMLButtonElement;
            button.type = "button";
            button.dataset.source = key;
            buttons.set(key, button);
          }
          const input = add(controls, "input") as HTMLInputElement;
          const open = add(controls, "button", "Otwórz PDF");
          open.onclick = async () => {
            try {
              await Zotero.Reader.open(row.a.id, undefined, {
                openInWindow: true,
              });
            } catch {
              w.alert("Nie udało się otworzyć tego PDF-a.");
            }
          };
          const after = add(card, "div", "", "proposed");
          const update = () => {
            drafts[kind] = input.value;
            const plan = names(parent, kind, input.value);
            row.plan = undefined;
            input.setAttribute(
              "aria-invalid",
              String(!plan && kind !== "skip"),
            );
            if (!plan) {
              after.textContent =
                kind === "skip"
                  ? "Ten plik zachowa obie nazwy."
                  : "Podaj numer wersji, np. 3, lub zostaw puste pole.";
              return count();
            }
            if (plan.title === row.old.title && plan.file === row.old.file)
              after.textContent = "Nazwy są już zgodne.";
            else {
              row.plan = plan;
              after.textContent =
                "W Zotero  →  " + plan.title + "\nNa dysku  →  " + plan.file;
            }
            count();
          };
          const choose = (next: Kind) => {
            kind = next;
            for (const [key, button] of buttons)
              button.setAttribute("aria-pressed", String(key === kind));
            input.hidden = kind === "skip";
            input.placeholder =
              kind === "arxiv"
                ? "Numer wersji, np. 3 (puste = nieznana)"
                : "Konferencja i rok, np. ICLR 2023";
            input.setAttribute("aria-label", input.placeholder);
            input.value = drafts[kind];
            update();
          };
          for (const [key, button] of buttons)
            button.onclick = () => choose(key);
          input.oninput = update;
          choose(kind);
        }
        count();
        save.onclick = () => {
          if (!save.disabled) {
            resolve(true);
            w.close();
          }
        };
      },
      { once: true },
    ),
  );
}

export type DownloadSource = { kind: "arxiv" | "published"; version?: string };
export async function renameMerged(
  parent: Zotero.Item,
  preprintIDs: Set<number>,
  preprintURL: string,
  downloads: Map<number, DownloadSource>,
) {
  const changes: Change[] = [];
  const skipped: string[] = [];
  const arxiv = arxivRef(preprintURL);
  for (const id of parent.getAttachments()) {
    try {
      const a = await Zotero.Items.getAsync(id);
      if (!a || !a.isPDFAttachment() || a.deleted) continue;
      const old = a.getField("title"),
        file = a.attachmentFilename;
      if (
        !a.isEditable() ||
        a.isLinkedFileAttachment() ||
        !(await a.fileExists())
      ) {
        skipped.push(file);
        continue;
      }
      const source = downloads.get(id);
      if (
        !source &&
        /\b(supp(?:lement(?:ary|al)?)?|appendix|errata|review|slides|poster|suplement|dodatek)\b/i.test(
          old + " " + file,
        )
      ) {
        skipped.push(file);
        continue;
      }
      const stamp = await readStamp(a);
      const tags = a.getTags().map((t) => t.tag);
      const url = a.getField("url");
      const found = identify(stamp, url, tags, old, file);
      const ref =
        arxivRef(stamp) ||
        tags
          .filter((t) => /^arxiv:/i.test(t))
          .map(arxivRef)
          .find(Boolean) ||
        arxivRef(url);
      const original = preprintIDs.has(id);
      let plan: Plan | undefined;
      if (
        found.kind === "arxiv" &&
        (!arxiv || !ref || ref.id === arxiv.id) &&
        (!source?.version || found.detail === source.version)
      ) {
        plan = names(parent, "arxiv", found.detail);
      } else if (!ref?.version && found.kind !== "arxiv") {
        if (
          source?.kind === "arxiv" ||
          (original &&
            arxiv &&
            ref?.id === arxiv.id &&
            found.kind !== "published")
        ) {
          plan = names(parent, "arxiv", source?.version || "");
        } else if (
          !ref &&
          (source?.kind === "published" ||
            found.kind === "published" ||
            (!original &&
              parent.itemType !== "preprint" &&
              /^(?:full text PDF|PDF|Full Text)$/i.test(old) &&
              url &&
              url === parent.getField("url")))
        ) {
          plan = names(parent, "published", venueOf(parent));
        }
      }
      if (!plan) {
        skipped.push(file);
        continue;
      }
      if (plan.title === old && plan.file === file) continue;
      await applyName(a, plan);
      if (old !== plan.title) changes.push(["Tytuł PDF", old, plan.title]);
      if (file !== plan.file) changes.push(["Plik", file, plan.file]);
    } catch (e) {
      skipped.push("PDF #" + id + " • " + String(e));
    }
  }
  return { changes, skipped };
}
