import { organize, names, readStamp, applyName } from "./names";
import { review, type Candidate } from "./review";
import {
  fetcherFromText,
  findPublications,
  queryFromItem,
} from "../publication-lookup";
import { defaultFetcher, type Fetcher } from "../arxiv-update/fetcher";
import { config } from "../../../package.json";
import {
  arxivRef,
  historyRows,
  changedFields,
  diff,
} from "../../utils/versions";
import { PreferPDF } from "../prefer-pdf";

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
    const stamp = await readStamp(a);
    if (stamp) stamps.set(a.id, stamp);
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
      const plan = names(item.getField("title"), "arxiv", String(v))!;
      const title = plan.title;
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
      log.push(title + " · " + date + " • " + key);
      a.addTag("arXiv:" + key);
      await a.saveTx();
      await applyName(a, plan);
    }
  } catch (e) {
    log.push(String(e));
  }
  show("arXiv PDF", header + log.join("\n"));
}

export async function refresh(
  item: Zotero.Item,
  fetch: Fetcher | ((url: string) => Promise<string>) = defaultFetcher,
  choose = review,
  show = report,
) {
  const before = { ...item.toJSON() };
  const query = queryFromItem(item);
  const preprint = query.kind === "preprint";
  const url = query.url;
  const fetcher: Fetcher =
    typeof fetch === "function" ? (fetcherFromText(fetch) as Fetcher) : fetch;
  const { candidates: found, failures } = await findPublications(
    query,
    fetcher,
    { enrich: true },
  );
  const works = found.map((candidate) => candidate.publication);
  if (!works.length)
    return show(
      "Nie znaleziono pasującej publikacji",
      item.getDisplayTitle() +
        "\n\nSprawdź tytuł, pierwszego autora i typ wpisu. Niczego nie zmieniono." +
        (failures.length
          ? "\nNiedostępne źródła • " + [...new Set(failures)].join(", ")
          : ""),
    );
  const reviewCandidates: Candidate[] = works.map((w): Candidate => {
    const conference = w.kind === "conferencePaper";
    const target = Zotero.ItemTypes.getID(w.kind);
    if (!target) throw Error("Nieobsługiwany typ publikacji.");
    const fields: Record<string, string | undefined> = {
      title: w.title,
      DOI: w.doi,
      publisher: w.publisher,
      pages: w.pages,
      volume: w.volume,
      issue: w.issue,
      conferenceName: w.conferenceName,
      [conference ? "proceedingsTitle" : "publicationTitle"]: w.venue,
      date: w.date,
      url: !url || arxivRef(url) ? w.url : undefined,
    };
    if (preprint) {
      const extra = item.getField("extra");
      const lines = extra ? extra.split("\n") : [];
      const preserve = (line: string) => {
        if (!lines.includes(line)) lines.push(line);
      };
      const id = [item.getField("archiveID"), url, item.getField("DOI")]
        .map(arxivRef)
        .find(Boolean);
      if (id) preserve("arXiv:" + id.id + (id.version ? "v" + id.version : ""));
      for (const n of item.getFieldsNotInType(target, true) || []) {
        const field = Zotero.ItemFields.getName(n);
        const value = item.getField(field);
        if (field === "archiveID" && arxivRef(value)) continue;
        if (field === "repository" && id && /^arxiv(\.org)?$/i.test(value))
          continue;
        if (value) preserve("Preprint " + field + ": " + value);
      }
      fields.extra = lines.join("\n");
    }
    const changes = Object.entries(fields)
      .filter((entry): entry is [string, string] => !!entry[1])
      .filter(
        ([k, v]) =>
          v &&
          Zotero.ItemFields.isValidForType(
            Zotero.ItemFields.getID(k),
            target,
          ) &&
          item.getField(k) !== v &&
          !(k === "date" && item.getField(k).includes(v)),
      );
    const rows = changes.map(([k, v]): [string, string, string] => [
      k,
      item.getField(k),
      v,
    ]);
    if (preprint) {
      rows.unshift(["itemType", "preprint", w.kind]);
      if (!w.doi && arxivRef(item.getField("DOI")))
        rows.push(["DOI", item.getField("DOI"), ""]);
    }
    return {
      title: w.title,
      authors: w.authors.join(", ") || "Brak danych o autorach",
      venue: w.venue || "Brak miejsca publikacji",
      year: w.date.slice(0, 4) || "Brak roku",
      doi: w.doi || "",
      source: w.source,
      url: w.url,
      changes: rows,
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
    reviewCandidates,
  );
  if (!changes.length) return;
  if (diff(before, { ...item.toJSON() }))
    throw Error(
      "Wpis zmienił się podczas wyszukiwania. Niczego nie zapisano. Ponów wyszukiwanie.",
    );
  try {
    const type = changes.find(([k]) => k === "itemType")?.[1];
    if (preprint) {
      if (!type || !["conferencePaper", "journalArticle"].includes(type))
        throw Error("Brak typu publikacji.");
      const target = Zotero.ItemTypes.getID(type);
      if (!target) throw Error("Nieznany typ.");
      item.setType(target);
    }
    for (const [k, v] of changes)
      if (k !== "itemType") item.setField(k, v || false);
    await item.saveTx({ notifierData: { skipRenameFile: true } });
  } catch (e) {
    await item.reload(["primaryData", "itemData", "creators"], true);
    throw e;
  }
  show(
    "Zapisano zmiany metadanych",
    item.getDisplayTitle(),
    changedFields(before, { ...item.toJSON() }),
  );
}

const busy = new Set<number>();
export function versionMenus() {
  const menus: _ZoteroTypes.MenuManager.LibraryMenuOptions["menus"] = [];
  for (const action of ["latest", "history", "refresh", "organize"]) {
    const selected = () =>
      Zotero.getActiveZoteroPane()?.getSelectedItems() || [];
    menus.push({
      menuType: "menuitem",
      l10nID: config.addonRef + "-menuitem-" + action,
      onShowing: (_e, { setVisible }) => {
        const items = selected();
        if (action === "organize")
          return setVisible(
            items.length === 1 &&
              (PreferPDF.canPrefer(items) ||
                (items[0].isRegularItem() && items[0].numAttachments() > 0)) &&
              items[0].isEditable(),
          );
        setVisible(
          items.length === 1 &&
            items[0].isEditable() &&
            ["journalArticle", "conferencePaper", "preprint"].includes(
              items[0].itemType,
            ) &&
            !busy.has(items[0].id),
        );
      },
      onCommand: async () => {
        const [selectedItem] = selected();
        const item =
          action === "organize" && selectedItem?.parentItem
            ? selectedItem.parentItem
            : selectedItem;
        if (!item || busy.has(item.id)) return;
        busy.add(item.id);
        try {
          if (action === "organize") await organize(item);
          else if (action === "refresh") await refresh(item);
          else await versions(item, action === "history");
        } catch (e) {
          win().alert(String(e));
        } finally {
          busy.delete(item.id);
        }
      },
    });
  }
  return menus;
}
