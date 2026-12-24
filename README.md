## What's new in the PDF Versions fork

[**Get the fork on the `pdf-versions` branch**](https://github.com/leszkolukasz/zotero-arxiv-workflow/tree/pdf-versions) · [Installation and usage](https://github.com/leszkolukasz/zotero-arxiv-workflow/blob/pdf-versions/PDF-VERSIONS.md)

All item actions are grouped under **arXiv Workflow** in the right-click menu.

- **Default PDF preference** now opens the highest recognized arXiv revision by default. Choose Published or Zotero ordering in Settings. **Prefer this PDF** pins an exception until you select **Reset to automatic selection**.
- **PDF filenames** follow your Zotero-style template by default: `FirstCreator - Year - Title`, followed by the source suffix such as `(arXiv v7)` or `(Published - ICLR 2023)`. Edit the template in **Settings → arXiv Workflow → PDF filename template**; Zotero's `firstCreator`, `year`, `title`, `authors` and other template variables are supported.

- **Find and merge published version** uses the same publication-search engine as **Refresh publication metadata…**, including the same source on/off settings, cross-source verification and OpenAlex/Crossref/DBLP/PubMed/Semantic Scholar fallbacks. It imports the verified record, merges it into the preprint and automatically names recognized stored PDFs after merging using the filename template and source suffix, including the original arXiv attachment. The report lists changes and skipped files.
- **Add latest arXiv PDF…** adds the latest revision to a preprint, conference paper or journal article, even after a merge. It keeps existing PDFs and names new files `FirstCreator - Year - Title (arXiv v7).pdf`.
- **Show arXiv version history** lists submission dates and recognized local copies. Download selected revisions or all missing versions.
- **Organize PDF names…** previews every PDF under the selected item. Check the source, edit the arXiv version or publication venue, and apply both attachment titles and filenames. Unidentified files start as “Bez zmian”.
- **Refresh publication metadata…** can convert a preprint in place to a conference paper or journal article. It also fills in published records. It uses the same shared engine as **Find and merge**: related/preprint DOIs, proceedings pages, OpenAlex, Semantic Scholar, DBLP, PubMed and Crossref, respecting the source toggles in Settings. Review the proposed type and field changes before saving. The item key, authors and PDF attachments stay in place. The arXiv identifier is retained in Extra.
- **Change reports** show old and new field values after a metadata refresh or merge.

The release links below point to the original plugin. Installing this fork replaces the original plugin.

---

<p align="center"><img src="./addon/content/icons/favicon.svg" width="200"></p>
<h1 align="center">arXiv Workflow for Zotero</h1>
<p align=center>
  <a href="https://github.com/AllanChain/zotero-arxiv-workflow/releases">
    <img src="https://img.shields.io/github/v/release/AllanChain/zotero-arxiv-workflow" alt="GitHub release">
  </a>
  <a href="https://github.com/windingwind/zotero-plugin-template">
    <img src="https://img.shields.io/badge/Using-Zotero%20Plugin%20Template-blue?logo=github" alt="Using Zotero Plugin Template">
  </a>
  <a href="https://github.com/AllanChain/zotero-arxiv-workflow/releases">
    <img src="https://img.shields.io/github/downloads/AllanChain/zotero-arxiv-workflow/zotero-arxiv-workflow.xpi?logo=zotero&logoColor=%23CC2936" alt="total downloads">
  </a>
</p>

This Zotero plugin addresses the pain when you store papers from arXiv and want to update your Zotero entry when they are published.

> [!Warning]
> This plugin only supports Zotero 8, 9, and 10.
>
> Although data loss is rare, I strongly recommend you to check the results manually after operations.

## ✨ Features

- 🪢 Merge a preprint item and a journal article item without pain
- 🗃️ Easy to set which PDF to open by default
- 📄 Search online if a preprint paper is published or updated and update the information and PDF accordingly
- 🌐 Download the latest version of published PDF

## 🤔 Why?

Easier workflow with arXiv paper!

- The Zotero built-in merging feature does not support merging items of different type, therefore an arXiv paper and a journal article cannot merge.
- I need the journal information from the journal item, while keeping the ID the same as the arXiv one. Because many plugins store data based on item ID, and I do not want to lose them.

## 🪐 How?

This plugin focusing on the following workflow:

- One parent item for both arXiv and published version.
  - Keeping both items and relating them is also possible in Zotero, but not the focus of this plugin.
- Item ID from the preprint item is used.
  - Some plugins store data based on item ID.
- Metadata from the published version is used.
  - Usually, only the metadata of the publish version is needed to cite.
  - However, something like the creation date follows the preprint item.
  - The URL for the preprint is kept in the snapshot or web link attachment.
- PDFs from both versions are kept.
  - In case there are some annotations on the preprint PDF.
  - And it is configurable which PDF to open by default.

The main logic of the merging process is demonstrated by the following plot:

```
Before:                                     After:
====================                        ====================
ItemID A (preprint)                         ItemID B
--------------------                        --------------------
Metadata A:                                 Metadata A:
Date added (A)                              Date added (B)
URL (A)                                     URL (B)
...                                         ...
--------------------               \        --------------------
PDF attachment a*         ----------\       PDF attachment a
...                       ----------/       PDF attachment b
====================               /        Web Link attachment
ItemID B (published)                        ...
--------------------                        ====================
Metadata B
Date added (B)                              * marks the default before merge
URL (B)
...
--------------------
PDF attachment b*
...
====================
```

## 📸 Screenshots

|          Merge arXiv           |          Prefer PDF           |
| :----------------------------: | :---------------------------: |
| ![Screenshot of merge arXiv][] | ![Screenshot of prefer PDF][] |

[Screenshot of merge arXiv]: https://github.com/AllanChain/zotero-arxiv-workflow/assets/36528777/ebd7bb02-9caf-4e32-8f42-2afa7f119354
[Screenshot of prefer PDF]: https://github.com/AllanChain/zotero-arxiv-workflow/assets/36528777/fe0dc757-6dbe-4d8b-894c-f806644686c7

## 🔧 Installation

Download `zotero-arxiv-workflow.xpi` from the [release page](https://github.com/AllanChain/zotero-arxiv-workflow/releases). Firefox users need to right-click on the link and use "Save link as" instead of direct downloading it. After downloading, click "Tools" > "Plugins" in Zotero menu and drag the downloaded file into the dialog.

## 🎈 Explanation of each feature

Features can be disabled from the plugin settings, but this will not affect the JavaScript API.

### 🪢 Merge arXiv paper and the published one

The main logic of merging items is described [above](#-how). A few points to emphasis:

- Select and only select two items: an arXiv paper and its published version.
  - Do NOT select anything else, including any attachments of an item.
- An item is considered published if it has type "Journal Article" or "Conference Paper".
- The item for published version is deleted and the item for arXiv version will have updated info and attachments.
- If the titles of these two items are different, a dialog will popup to ask user confirmation.

<details>
<summary>JavaScript API</summary>

```typescript
async Zotero.arXivWorkflow.api.merge(
  preprintItem: Zotero.Item,
  publishedItem: Zotero.Item,
  suppressWarn = false,
)
```

This function assumes that the first argument is an arXiv version and the second is the published one. Currently, no checks will be performed to ensure this. The function caller is responsible to make sure the `type` of items is correct.

If `suppressWarn` is `true`, no confirmation dialog will popup if the title of two items are different.

</details>

### 🗃️ Prefer to open a specific PDF

In **Settings → arXiv Workflow → Default PDF preference**, choose **Latest arXiv version** (default), **Published version** or **Zotero default**. Automatic modes recognize versioned attachment titles, filenames, tags and URLs. The highest confirmed version wins, even when it was added earlier. Published PDFs need a Published label. When the requested type is unavailable, the plugin keeps Zotero's order among non-supplement PDFs. Zotero default preserves native ordering.

Right-click a PDF → **arXiv Workflow → Prefer this PDF** to override the global setting for its parent. The choice stays in this Zotero profile across downloads and restarts. Right-click any PDF under that item → **Reset to automatic selection** to clear it. A missing or trashed attachment record stops taking precedence. Opening a specific attachment directly still opens that attachment.

The plugin reorders Zotero's attachment candidates while enabled. It leaves attachment URLs and dates intact. Older releases modified those fields, so past manual choices cannot be recovered reliably. Reapply any exceptions once after upgrading.

<details>
<summary>JavaScript API</summary>

```typescript
async Zotero.arXivWorkflow.api.preferPDF(
  selectedAttachment: Zotero.Item
)
```

Pass a child PDF attachment. To clear its parent’s override, use `Zotero.arXivWorkflow.api.resetPDF(selectedAttachment)`.

</details>

### 📄 Search for updated version of a preprint

If you have a preprint item and want to find if it has been published in a journal or updated on the preprint server, you can right click on the preprint item and select "Find and merge published version". Supported preprint servers include [arXiv](https://arxiv.org), [bioRxiv](https://www.biorxiv.org), [medRxiv](https://www.medrxiv.org), [chemRxiv](https://chemrxiv.org), and [PsyArxiv](https://osf.io). This will search:

1. Published versions by trying:
   1. Related DOI from the preprint server ([arXiv](https://arxiv.org), [bioRxiv](https://www.biorxiv.org), [medRxiv](https://www.medrxiv.org), [chemRxiv](https://chemrxiv.org)), which may be updated if the paper got published
   2. [OpenAlex](https://openalex.org) API
   3. [Semantic Scholar](https://www.semanticscholar.org) API
   4. [DBLP](https://dblp.org) API
   5. [PubMed](https://pubmed.ncbi.nlm.nih.gov) API
   6. [Crossref](https://www.crossref.org) API — adding a contact email in the plugin settings is recommended, as Crossref asks API users to identify themselves so it can give them more reliable service (the "polite pool")

   DBLP, PubMed, and Crossref are matched by title, so a paper the publisher renamed can still be found — when it is, the plugin asks you before merging (see below).

2. If no published version is found, or you tell the plugin that the suggestion was wrong, it then checks [arXiv](https://arxiv.org) for a newer version of your preprint

> [!Note]
>
> It is not trivial to correctly find the published version. If it fails, you'd better add the journal article item manually and use the merge feature this plugin provides.

If a published version is found, a new item will be created automatically and the published PDF will be downloaded. If you do not have access to the journal PDFs, you can disable downloading PDF from settings, and just update the metadata.
After that, the preprint item and the newly created journal item will be merged with the same logic as mentioned earlier.

Because the search matches on the title, your paper can still be found when the publisher changed its name slightly:

- Your preprint: SOAP: Improving and Stabilizing Shampoo using Adam
- The published version: SOAP: Improving and Stabilizing Shampoo using Adam **for Language Modeling**

Two things must also be true before the plugin offers such a match: the first author has to be the same person, and the published paper cannot be older than your preprint.

Even then the plugin does not merge it, because a similar title is not proof. The row turns orange and says **Fuzzy match found.** with a **Click to check** link. That link opens a dialog which puts the two titles under each other and colors the words that differ, so you can see how close the match is. It also tells you which database the suggestion came from, where the paper was published and when, and links to the published paper's page so you can look it up yourself. Then:

- **Confirm** merges the published version into your preprint, exactly as an automatic match would.
- **Skip** means "not my paper". Your preprint is left as it is and the plugin only checks arXiv for a newer version.
- Closing the dialog decides nothing. The row stays orange, and it survives closing the update window, so you can answer later.

Nothing is merged and nothing is deleted before you confirm.

<details>
<summary>JavaScript API</summary>

```typescript
async Zotero.arXivWorkflow.api.arXivUpdate(
  preprintItem: Zotero.Item
)
```

This function assumes that the argument is an arXiv item, and no checks will be performed to ensure this. The function caller is responsible to perform the checks.

The call returns as soon as the update window is open; it does not wait for the update to finish. If the plugin finds a match it is not sure about, the item stays orange in that window until you confirm or skip it.

</details>

### 🌐 Download publisher PDF

> [!Tip]
>
> This feature requires journal subscription.

Say you have an arXiv paper PDF and import it into Zotero. Zotero finds that it has been published and uses the information from the published version. A few days later you might want to download the published version because it might be different from the arXiv one. With original Zotero, you have to open the journal URL, download the PDF, and add it as an attachment. With this plugin, it is as easy as right click and select "Download publisher PDF".

<details>
<summary>JavaScript API</summary>

```typescript
async Zotero.arXivWorkflow.api.updatePDF(
  journalItem: Zotero.Item
)
```

This function assumes that the argument is an journal item, and no checks will be performed to ensure this. The function caller is responsible to perform the checks.

Under the hood, this just calls `Zotero.Attachments.addAvailableFile` and limits the download source to DOI only.

</details>

## 💻 Development

This repo is created from the [Zotero plugin template](https://github.com/windingwind/zotero-plugin-template), please follow the [quick start guide](https://github.com/windingwind/zotero-plugin-template?tab=readme-ov-file#quick-start-guide).

The following resources are also helpful:

- [Zotero 7 for Developers](https://www.zotero.org/support/dev/zotero_7_for_developers)
- [Zotero 8 for Developers](https://www.zotero.org/support/dev/zotero_8_for_developers)
- [Zotero 10 for Developers](https://www.zotero.org/support/dev/zotero_10_for_developers)
- [Zotero Plugin Development](https://www.zotero.org/support/dev/client_coding/plugin_development)
