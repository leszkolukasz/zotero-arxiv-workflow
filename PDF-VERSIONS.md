# PDF Versions • 0.4.4-beta.5

This fork uses the upstream add-on ID and preferences. Installing its XPI replaces the upstream build. Keep the upstream installer if you want to switch back. This build omits the upstream update feed. Build locally with Node 22, `npm ci` and `npm run build`. Install `build/zotero-arxiv-workflow.xpi` via Tools → Plugins → Install Plugin From File.

## Keep the published citation and add arXiv revisions

Right-click an item and open **arXiv Workflow**. The submenu shows only actions available for your selection.

Select one editable conference paper, journal article or preprint, including an entry previously merged by arXiv Workflow.

- **Add latest arXiv PDF…** looks for a version on the first PDF page, in attachment tags and URLs, or in the parent record. If the ID is ambiguous or missing it searches OpenAlex using the paper title. Check the suggestion or paste an arXiv ID. Check both titles before confirming.
- **Show arXiv version history** lists the submission dates. Enter `1,3` or `all` to add missing revisions. A check mark means an identified version is on disk. Unidentified PDFs can result in duplicates. This checks versions, not file hashes.
- New attachments carry a tag such as `arXiv:1706.03762v7`, a dated title, and a filename ending in `(arXiv v7).pdf`. The two commands leave existing files intact. Zotero or a separate file manager can subsequently rename them.
- To label a publication, right-click the specific **PDF** and choose **Label as published PDF…**. Enter a short venue and year such as `ICLR 2025`. Confirm the rename. This also renames linked files on disk.
- To change the default on new downloads, enable **Prefer newly downloaded latest arXiv PDF**. This uses the upstream preference mechanism, which changes the attachment URL and date added. The version tag remains. It is off by default.

## Refresh and review

**Refresh publication metadata…** checks a supported proceedings URL (PMLR, NeurIPS, ACL Anthology or CVF) and then a publication DOI via Crossref. Without a verified match it searches OpenAlex by title, followed by Crossref if needed. OpenReview links come from OpenAlex. Exact normalized titles are preferred. A near match requires at least 90% title similarity and the same first-author surname. Conflicting first authors or dates more than two years apart can exclude a candidate. If multiple records match, compare authors, venue, year and DOI and select **Porównaj zmiany** on a result. A single match opens the comparison directly. Uncheck any fields to keep unchanged. **Wróć do wyników** returns to the list. Only **Zapisz zaznaczone zmiany** writes to Zotero. Escape or **Anuluj bez zapisu** cancels the operation. The lookup covers titles, venue, DOI, publisher, date, pages, volume and issue when supported. Authors are used for matching only. A publication link may be proposed for a blank or arXiv URL. An arXiv DOI is never proposed as a publication DOI. An existing arXiv DOI is left intact if no publication DOI is available.

The report window shows old → saved values after refresh and merge. Reports accumulate until the window closes. The original **Find and merge published version** command still runs the original preprint merge workflow, including its optional removal of unannotated attachments. Leave that removal setting off to keep old PDFs. Use **Add latest arXiv PDF…** for a download without changing parent metadata.

Requests send identifiers or titles to arXiv, OpenAlex or Crossref. Crossref title searches may include the first author’s surname. Supported proceedings pages are fetched directly. PDF text extraction runs locally. No scheduled scans are added.
