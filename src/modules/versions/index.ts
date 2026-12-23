import { review, type Candidate } from "./review";
import { config } from "../../../package.json";
import { arxivRef, historyRows, diff } from "../../utils/versions";
import { PreferPDF } from "../prefer-pdf";
import { getPref } from "../../utils/prefs";
import { report } from "../../utils/report";

const win = () => Zotero.getMainWindow()!;
async function request(url: string) {
  return (await Zotero.HTTP.request("GET", url, { timeout: 25000 }))
    .responseText;
}
export async function versions(
  item: Zotero.Item,
  history: boolean,
  fetchText = request,
  importPDF = (opts: {
    url: string;
    parentItemID: number;
    libraryID: number;
    contentType: string;
    title: string;
    renameIfAllowedType: boolean;
    referrer: string;
  }) => Zotero.Attachments.importFromURL(opts),
  confirm = (s: string) => win().confirm(s),
  show = report,
) {
  const attachments = (
    await Promise.all(
      item.getAttachments().map((id) => Zotero.Items.getAsync(id)),
    )
  ).filter((a): a is Zotero.Item => !!a);
  const stamps = new Map<number, string>();
  for (const a of attachments) {
    if (
      !a.isPDFAttachment() ||
      !(await a.fileExists()) ||
      a.getTags().some((t) => arxivRef(t.tag)?.version)
    )
      continue;
    try {
      const text = (await Zotero.PDFWorker.getFullText(a.id, 1)).text;
      const stamp = text
        .match(
          /arXiv:\s*(?:[a-z.-]+\/\d{7}|\d{4}\.\d{4,5})v\d+\s+\[[^\]]+\]/i,
        )?.[0]
        .split("[")[0]
        .trim();
      if (stamp) stamps.set(a.id, stamp);
    } catch (e) {
      ztoolkit.log(e);
    }
  }
  const refs = [
    ...stamps.values(),
    item.getField("url"),
    item.getField("archiveID"),
    item.getField("DOI"),
    ...item.getField("extra").split("\n"),
    ...attachments.flatMap((a) => [
      a.getField("url"),
      ...a.getTags().map((t) => t.tag),
    ]),
  ].map(arxivRef);
  const ids = [...new Set(refs.map((r) => r?.id).filter(Boolean))];
  let id = ids.length === 1 ? ids[0] : undefined;
  if (!id) {
    const query = encodeURIComponent(item.getField("title"));
    const candidates: string[] = [];
    try {
      const search = JSON.parse(
        (await fetchText(
          "https://api.openalex.org/works?per_page=3&select=title,locations&search=" +
            query,
        )) || "{}",
      );

      for (const work of search.results)
        for (const loc of work.locations || []) {
          const ref =
            arxivRef(loc.landing_page_url || "") || arxivRef(loc.pdf_url || "");
          if (ref) candidates.push(ref.id + " — " + work.title);
        }
    } catch (e) {
      ztoolkit.log(e);
    }
    const answer = win().prompt(
      "Która praca odpowiada wpisowi „" +
        item.getDisplayTitle() +
        "”? Wklej identyfikator lub adres arXiv. Przed pobraniem zobaczysz tytuł i wersję.\n" +
        [...new Set(candidates)].join("\n"),
      ids[0] || candidates[0]?.split(" ")[0] || "",
    );
    if (!answer) return;
    id = arxivRef(answer)?.id;
  }
  if (!id)
    throw Error(
      "Nie rozpoznano adresu. Wklej identyfikator w formacie 1706.03762 lub adres strony arXiv.",
    );
  const url = "https://arxiv.org/abs/" + id;
  const doc = new (win().DOMParser)().parseFromString(
    await fetchText(url),
    "text/html",
  );
  const rows = historyRows(
    doc.querySelector(".submission-history")?.textContent || "",
  );
  if (!rows.length) throw Error("No submission history for " + id);
  const local = new Set<number>();
  for (const a of attachments) {
    if (!a.isPDFAttachment() || !(await a.fileExists())) continue;
    for (const value of [
      stamps.get(a.id) || "",
      a.getField("url"),
      ...a.getTags().map((t) => t.tag),
    ]) {
      const r = arxivRef(value);
      if (r?.id === id && r.version) local.add(r.version);
    }
  }
  const list = rows
    .map(
      (r) => "v" + r.v + "   " + r.date + (local.has(r.v) ? "   ✓ local" : ""),
    )
    .join("\n");
  const name =
    doc.querySelector("meta[name=citation_title]")?.getAttribute("content") ||
    doc.title;
  const header = item.getDisplayTitle() + "\n↔ " + name + "\n" + url + "\n\n";
  let wanted = [rows[0].v];
  if (history) {
    const input = win().prompt(
      header +
        list +
        "\n\nWpisz numery wersji do pobrania, np. 1,3 lub all dla wszystkich. Wersje oznaczone ✓ są już na dysku.",
      String(rows[0].v),
    );
    if (!input) return;
    wanted =
      input.trim() === "all"
        ? rows.map((r) => r.v)
        : input.split(",").map((s) => Number(s.trim().replace(/^v/, "")));
    if (wanted.some((n) => !rows.some((r) => r.v === n)))
      throw Error("Nie ma takiej wersji. Podaj numery z listy, np. 1,3.");
  }
  const todo = rows
    .filter((r) => wanted.includes(r.v) && !local.has(r.v))
    .reverse();
  if (!todo.length) return show("arXiv • already stored", header + list);
  if (!confirm(header + "Add " + todo.map((r) => "v" + r.v).join(", ") + "?"))
    return;
  const log: string[] = [];
  try {
    for (const { v, date } of todo) {
      if (log.length) await Zotero.Promise.delay(3100);
      const key = id + "v" + v;
      const title = "arXiv v" + v + " · " + date;
      const a = await importPDF({
        parentItemID: item.id,
        libraryID: item.libraryID,
        url: "https://arxiv.org/pdf/" + key,
        contentType: "application/pdf",
        title,
        renameIfAllowedType: false,
        referrer: url,
      });
      if (!a || !a.isPDFAttachment()) throw Error("PDF unavailable: " + key);
      log.push(title + " • " + key);
      a.addTag("arXiv:" + key);
      a.setField("title", title);
      await a.saveTx();
      const base = Zotero.File.getValidFileName(item.getField("title")).slice(
        0,
        100,
      );
      const file = base + " (arXiv v" + v + ").pdf";
      if (
        a.attachmentFilename !== file &&
        (await a.renameAttachmentFile(file, false)) !== true
      )
        log.push("Could not rename " + file);
      if (v === rows[0].v && getPref("versions.prefer"))
        await PreferPDF.prefer(a);
    }
  } catch (e) {
    log.push(String(e));
  }
  show("arXiv PDF", header + log.join("\n"));
}

export async function refresh(
  item: Zotero.Item,
  fetchText = request,
  choose = review,
  show = report,
) {
  const before = { ...item.toJSON() };
  const doi = item.getField("DOI").replace(/^https?:\/\/doi.org\//i, "");
  const byDOI = doi && !/^10\.48550\//i.test(doi);
  const msg = JSON.parse(
    (await fetchText(
      "https://api.crossref.org/works" +
        (byDOI
          ? "/" + encodeURIComponent(doi)
          : "?rows=5&query.title=" +
            encodeURIComponent(item.getField("title"))),
    )) || "{}",
  ).message;
  const works = (byDOI ? [msg] : msg.items).filter(
    (w: { type: string }) =>
      w.type ===
      (item.itemType === "conferencePaper"
        ? "proceedings-article"
        : "journal-article"),
  );
  if (!works.length)
    return show(
      "Crossref",
      "Brak wyników dla tego typu publikacji. Sprawdź tytuł i DOI w Zotero. Niczego nie zmieniono.",
    );
  const candidates: Candidate[] = works.map((w: typeof msg): Candidate => {
    const fields: Record<string, string> = {
      title: w.title?.[0],
      DOI: w.DOI,
      publisher: w.publisher,
      pages: w.page,
      volume: w.volume,
      issue: w.issue,
      conferenceName: w.event?.name,
      [item.itemType === "conferencePaper"
        ? "proceedingsTitle"
        : "publicationTitle"]: w["container-title"]?.[0],
      date: w.published?.["date-parts"]?.[0]
        ?.map((n: number) => String(n).padStart(2, "0"))
        .join("-"),
    };
    const changes = Object.entries(fields).filter(
      ([k, v]) =>
        v &&
        Zotero.ItemFields.isValidForType(
          Zotero.ItemFields.getID(k),
          item.itemTypeID,
        ) &&
        item.getField(k) !== v &&
        !(k === "date" && item.getField(k).includes(v)),
    );
    return {
      title: w.title?.[0] || "Brak tytułu",
      authors:
        w.author
          ?.map(
            (a: { given?: string; family?: string; name?: string }) =>
              a.name || [a.given, a.family].filter(Boolean).join(" "),
          )
          .join(", ") || "Brak danych o autorach",
      venue:
        [w.event?.name, w["container-title"]?.[0]]
          .filter(Boolean)
          .join(" · ") || "Brak danych o miejscu publikacji",
      year: String(w.published?.["date-parts"]?.[0]?.[0] || "Brak roku"),
      doi: w.DOI || "Brak DOI",
      changes: changes.map(([k, v]) => [k, item.getField(k), v]),
    };
  });
  const changes = await choose(
    [
      item.getDisplayTitle(),
      item.getField("firstCreator"),
      item.getField("year"),
      item.getField("conferenceName") || item.getField("publicationTitle"),
    ]
      .filter(Boolean)
      .join(" · "),
    candidates,
  );
  if (!changes.length) return;
  if (diff(before, { ...item.toJSON() }))
    throw Error(
      "Wpis zmienił się podczas wyszukiwania. Niczego nie zapisano. Ponów wyszukiwanie.",
    );
  try {
    for (const [k, v] of changes) item.setField(k, v);
    await item.saveTx({ notifierData: { skipRenameFile: true } });
  } catch (e) {
    await item.reload(["itemData"], true);
    throw e;
  }
  show(
    "Zapisano zmiany metadanych",
    item.getDisplayTitle() + "\n\n" + diff(before, { ...item.toJSON() }),
  );
}

async function markPublished(a: Zotero.Item) {
  const parent = a.parentItem;
  if (!parent) return;
  const venue = win().prompt(
    "Wpisz nazwę konferencji lub czasopisma i rok, np. ICLR 2025. Za chwilę zobaczysz proponowaną nazwę pliku.",
    [
      parent.getField("conferenceName") ||
        parent.getField("publicationTitle") ||
        "Published",
      parent.getField("year"),
    ]
      .filter(Boolean)
      .join(" "),
  );
  if (!venue?.trim()) return;
  const before = a.getField("title") + " • " + a.attachmentFilename;
  const file =
    Zotero.File.getValidFileName(
      parent.getField("title").slice(0, 100) +
        " (" +
        venue.trim().slice(0, 44) +
        ")",
    ) + ".pdf";
  if (
    !win().confirm(
      "Zmienić nazwę pliku na dysku i oznaczyć go jako opublikowany?\n" +
        before +
        " → " +
        file,
    )
  )
    return;
  if (
    a.attachmentFilename !== file &&
    (await a.renameAttachmentFile(file, false)) !== true
  )
    throw Error("Could not rename " + file);
  a.setField("title", "Published · " + venue.trim());
  await a.saveTx();
  report(
    "Published PDF",
    before + " → " + a.getField("title") + " • " + a.attachmentFilename,
  );
}

const busy = new Set<number>();
export function registerVersions() {
  for (const action of ["latest", "history", "refresh", "published"]) {
    const selected = () =>
      Zotero.getActiveZoteroPane()?.getSelectedItems() || [];
    Zotero.MenuManager.registerMenu({
      menuID: config.addonRef + "-" + action,
      pluginID: config.addonID,
      target: "main/library/item",
      menus: [
        {
          menuType: "menuitem",
          l10nID: config.addonRef + "-menuitem-" + action,
          onShowing: (_e, { setVisible }) => {
            const items = selected();
            if (action === "published")
              return setVisible(
                items.length === 1 &&
                  PreferPDF.canPrefer(items) &&
                  items[0].isEditable(),
              );
            setVisible(
              items.length === 1 &&
                items[0].isEditable() &&
                (["journalArticle", "conferencePaper"].includes(
                  items[0].itemType,
                ) ||
                  (action !== "refresh" && items[0].itemType === "preprint")) &&
                !busy.has(items[0].id),
            );
          },
          onCommand: async () => {
            const [item] = selected();
            if (!item || busy.has(item.id)) return;
            busy.add(item.id);
            try {
              if (action === "published") await markPublished(item);
              else if (action === "refresh") await refresh(item);
              else await versions(item, action === "history");
            } catch (e) {
              win().alert(String(e));
            } finally {
              busy.delete(item.id);
            }
          },
        },
      ],
    });
  }
}
