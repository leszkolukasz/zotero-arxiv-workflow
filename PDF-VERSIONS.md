# PDF Versions • 0.4.4-beta.12

This fork uses the upstream add-on ID and preferences. Installing its XPI replaces the upstream build. Keep the upstream installer if you want to switch back. This build omits the upstream update feed. Build locally with Node 22, `npm ci` and `npm run build`. Install `build/zotero-arxiv-workflow.xpi` via Tools → Plugins → Install Plugin From File.

## Keep the published citation and add arXiv revisions

Right-click an item and open **arXiv Workflow**. The submenu shows only actions available for your selection.

Select one editable conference paper, journal article or preprint, including an entry previously merged by arXiv Workflow.

- **Add latest arXiv PDF…** looks for a version on the first PDF page, in attachment tags and URLs, or in the parent record. If the ID is ambiguous or missing it searches OpenAlex using the paper title. Check the suggestion or paste an arXiv ID. Check both titles before confirming.
- **Show arXiv version history** lists the submission dates. Enter `1,3` or `all` to add missing revisions. A check mark means an identified version is on disk. Unidentified PDFs can result in duplicates. This checks versions, not file hashes.
- New attachments carry a tag such as `arXiv:1706.03762v7`, a versioned title, and a filename ending in `(arXiv v7).pdf`. The two commands leave existing files intact. Zotero or a separate file manager can subsequently rename them.
- **Default PDF preference** applies to existing items and new downloads. **Latest arXiv version** selects the highest recognized revision. **Published version** favors a labeled publication. **Zotero default** keeps native ordering. Right-click a PDF → **arXiv Workflow → Prefer this PDF** for a local exception that survives new downloads. Use **Reset to automatic selection** on any sibling PDF to clear it. Previous manual choices based on date and URL edits must be set again.
- **PDF filenames** use Zotero's template syntax. The default matches Zotero's default rename template (`firstCreator - year - title`), and the plugin appends `(arXiv vN)` / `(Published - venue year)` automatically. Change the template in **Settings → arXiv Workflow → PDF filename template**. The short attachment title in Zotero remains `arXiv vN` or `Published · venue year`.

## Which command changes names?

| Command                                            | Existing PDFs                                                                    | New downloads                           |
| -------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------- |
| Organize PDF names…                                | Preview and rename selected files under one parent                               | None                                    |
| Add latest arXiv PDF… / Show arXiv version history | No                                                                               | Named with arXiv version                |
| Download publisher PDF                             | No                                                                               | Names the new stored PDF                |
| Find and merge published version / Merge arXiv     | Renames recognized stored PDFs using the final publication metadata and template | Names recognizable new stored downloads |
| Refresh publication metadata / Prefer this PDF     | No naming pass                                                                   | None                                    |

After merging, check the change report for renamed and skipped files. Linked files, conflicting versions and unrecognized PDFs require manual review. A confirmed arXiv PDF without an identifiable number gets the suffix `(arXiv)` rather than an assumed latest version.

Right-click the parent or one of its PDF attachments and choose **arXiv Workflow → Organize PDF names…**. Use the three buttons **Bez zmian**, **arXiv** and **Published** to choose a source for each PDF. The active button is blue. Switching back restores the version or venue you typed. The star identifies the current default attachment. Changing source labels can affect automatic selection. Use **Otwórz PDF** to verify the source. Conflicts and unidentified files start as **Bez zmian**. A versionless arXiv URL alone cannot establish the version. Enter a known number or leave the number blank for an unknown revision. **Zmień nazwy** changes the attachment title and filename, including linked files on disk. A filename collision is reported instead of overwriting another file. This command does not download, merge, delete, pin a PDF or edit citation fields.

| Attachment title        | Filename                                               |
| ----------------------- | ------------------------------------------------------ |
| arXiv v2                | Alon et al. - 2018 - Paper (arXiv v2).pdf              |
| arXiv · wersja nieznana | Alon et al. - 2018 - Paper (arXiv).pdf                 |
| Published · ICLR 2023   | Alon et al. - 2018 - Paper (Published - ICLR 2023).pdf |

## Refresh and review

Select one preprint, conference paper or journal article and choose **Refresh publication metadata…**. For a preprint, this searches both conference and journal records and previews a conversion of the existing item. Its key and attachments stay in place. The type change, preservation of preprint details in Extra and removal or replacement of an arXiv DOI are linked parts of conversion. Cancel to leave the preprint intact.

Both **Refresh publication metadata…** and **Find and merge published version** use one shared publication-search engine and the same **Settings → arXiv Workflow** source toggles. It checks related/preprint DOIs, supported proceedings pages (PMLR, ICLR, NeurIPS, ACL Anthology or CVF), OpenAlex (including its title-search endpoint), Semantic Scholar, DBLP, PubMed and Crossref, then enriches matching OpenAlex results from Crossref and publisher pages when those sources are enabled. Both commands reject conflicting first authors even on an exact title, and use the year encoded in the arXiv ID to handle late revisions. Near matches require at least 75% title similarity, a matching first-author surname and a publication year compatible with the arXiv submission. Author matching accounts for diacritics. The commands differ only in what they do with a verified match: Refresh previews field edits in place; Find and merge imports and merges the published item.

If multiple records match, compare authors, venue, year and DOI and select **Porównaj zmiany** on a result. A single match opens the comparison directly. Uncheck any fields to keep unchanged. **Wróć do wyników** returns to the list. Only **Zapisz zaznaczone zmiany** writes to Zotero. Escape or **Anuluj bez zapisu** cancels the operation. The lookup covers titles, venue, DOI, publisher, date, pages, volume and issue when supported. Authors are used for matching only. A publication link may be proposed for a blank or arXiv URL. An arXiv DOI is never proposed as a publication DOI. During preprint conversion the arXiv identifier is preserved in Extra.

The report window shows old → saved values after refresh and merge. Reports accumulate until the window closes. **Find and merge published version** keeps the preprint merge workflow after the shared search, including its optional removal of unannotated attachments. Leave that removal setting off to keep old PDFs. Use **Add latest arXiv PDF…** for a download without changing parent metadata.

Requests send identifiers or titles to arXiv, OpenAlex, Semantic Scholar, DBLP, PubMed or Crossref according to the enabled sources. Crossref title searches may include the first author’s surname. Supported proceedings pages are fetched directly. PDF text extraction runs locally. No scheduled scans are added.
