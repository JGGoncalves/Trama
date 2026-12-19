<p align="center">
  <img src="https://raw.githubusercontent.com/JGGoncalves/Trama/main/public/trama-logo.svg" alt="Trama Logo" width="96" height="96" />
</p>

<h1 align="center">Trama</h1>

<p align="center">
  <strong>Local-first academic research, PDF reading, atomic notes, knowledge graph, and structured manuscript writing with Typst.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Status-Early%20Stage%20(v0.1.2--alpha)-orange?style=flat-square" alt="Early Stage Alpha" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/Tauri-v2-FFC131?style=flat-square&logo=tauri&logoColor=black" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Vitest-68%20passing-6E9F18?style=flat-square&logo=vitest&logoColor=white" alt="Vitest 68 passing" />
  <img src="https://img.shields.io/badge/Local--First-Anti--Lock--In-DE843B?style=flat-square" alt="Local-First" />
</p>

---

> [!WARNING]
> **Early-Stage Software (`v0.1.2-alpha`)**
> Trama is still under active development and **should not be used in production** or as the sole copy of important academic work without regular backups. Features, internal formats, and UI flows are still evolving.

---

## What is Trama?

**Trama** brings the full scholarly writing workflow into one place — from searching papers online and highlighting PDFs to organizing ideas as atomic notes, spotting gaps in a knowledge graph, and exporting formatted manuscripts with **Typst** and **Hayagriva**.

Everything is **local-first**: your data stays on your machine (organized into project folders in the Desktop app, or stored in IndexedDB/LocalStorage in the browser), without cloud lock-in.

---

## What Works Today

- **Discover Dashboard (`Discover`)**
  - Dedicated search showcase for **OpenAlex**, **Semantic Scholar** (with automatic fallback to OpenAlex), **arXiv**, **OpenLibrary (ISBN)**, and **Crossref + Unpaywall (DOI)**.
  - Supports `author:`, `doi:`, and `year:` query filters, sorting (`Relevance` / `Newest`), `OA / PDF only` filter, and editorial cover/spine cards with on-demand OpenLibrary book covers and 1st-page PDF thumbnails (Desktop, cached in `.trama/thumb-cache/`).
  - Rich preview modal with full abstract, literal venue names (e.g., `M@n@gement`), suggested `[@citeKey]` copy, inline PDF preview, **Open Article Page**, **Open PDF URL**, and explicit **Import Reference** / **Import + Download PDF** actions.
- **Library (`Library`)**
  - Import **BibTeX (`.bib`)**, **RIS**, and **Import PDF** (extracts metadata/DOI/arXiv ID from the PDF and attaches it automatically).
  - Duplicate detection with 1-click merge, reading status, star ratings, and systematic review screening (*To Screen*, *Included*, *Excluded*).
- **PDF Reader (`PDF Reader`)**
  - Continuous scrolling, zoom, in-PDF search (`Find in PDF...`), text highlighting, and rectangular area selection (`Area` or `Alt + drag`) for figures and tables.
  - **`+ Append`** flow to combine non-contiguous excerpts with `[...]`, two-way jump between highlights and notes, and direct citation insertion into the Editor.
- **Atomic Notes & Synthesis Matrix (`Notes`)**
  - Six note types (*Direct Quote*, *Paraphrase*, *Analytical Note*, *Methodology*, *Empirical Finding*, *Counter-Argument*), `#concept` tags, and standalone notes.
  - **Literature Synthesis Matrix** (cross-reference table with 1-click Markdown copy) and `.md` importer with YAML frontmatter and `[[wikilinks]]`.
- **Knowledge Graph (`Knowledge Graph`)**
  - Interactive graph connecting references, notes, concepts, and manuscript sections.
  - Clickable **Research Gaps** (uncited notes, empty sections, etc.) and section outline creation straight from selected notes.
- **Structured Editor, Typst & Export (`Editor` & `Export`)**
  - `Write`, `Split` (live preview), `Full Paper`, and `Focus` modes with Undo/Redo, `Find & Replace`, word targets, and revision snapshots.
  - Citation autocomplete (`[` or `@`), footnotes (`[^1]`), LaTeX math (`$...$` / `$$...$$`), tables, images (`trama-asset://`), and cross-references (`[@fig:...]`, `[@tbl:...]`).
  - Visual **Document Setup** wired to **Typst** and **Hayagriva** (offline ABNT via `abnt.csl`, APA 7, IEEE, Chicago, MLA 9, Vancouver, Nature, Harvard, Springer LNCS, and ACM).
  - **Managed vs. Custom Typst mode:** toggle `Typst: Custom (trama-custom.typ)` in **Document Setup** to edit raw Typst directly at the top of **Sections** (Desktop) without visual settings overwriting your file.
  - Clean Desktop workspace folders: `library/`, `notes/`, `editor/` (`assets/`, `trama-manuscript.typ`, `trama-custom.typ`), `exports/` (compiled PDFs), and `.trama/` (technical caches).
  - Export to **PDF (Typst)**, **Word (`.docx`)**, **Typst (`.typ`)**, **Markdown (`.md`)**, **LaTeX (`.tex`)**, **BibTeX (`.bib`)**, **RIS**, **CSL-JSON**, **Bundle (`.zip`)**, and full **JSON** backup/restore.

---

## Roadmap (What Still Needs Work)

Since the project is in alpha, these areas will be improved step by step:

- [ ] **Real-world Desktop stability:** test longer writing sessions on macOS, Windows, and Linux and smooth out UI rough edges.
- [ ] **PDF highlighting accuracy:** improve text matching on multi-column PDFs, weak OCR, and complex line breaks.
- [ ] **Citation styles & Typst:** refine edge cases in ABNT and APA 7 formatting and expand native Typst previewing.
- [ ] **Online discovery:** handle external API rate limits more gracefully and improve PDF auto-downloads in browser mode.
- [ ] **Packaging & signing:** streamline macOS/Windows installers to avoid manual OS security prompts.

---

## How to Run & Build

Trama uses an isolated local toolchain under `.toolchain/` via `./scripts/run.sh` (no global Node or Rust installation required when the local toolchain is present).

```bash
# Run the Web app in development mode
./scripts/run.sh dev

# Run the Desktop app (Tauri v2) in development mode
./scripts/run.sh tauri dev

# Run TypeScript checks and automated tests
./scripts/run.sh typecheck
./scripts/run.sh test

# Build the frontend production bundle
./scripts/run.sh build

# Build the Desktop installer (Tauri)
./scripts/run.sh tauri build
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `⌘K` / `Ctrl+K` | Command Palette & global search |
| `⌘,` / `Ctrl+,` | General Settings |
| `⌘F` / `Ctrl+F` | Find & Replace in Editor |
| `⌘Z` / `⌘⇧Z` | Undo / Redo in Editor |
| `[` or `@` | Inline citation autocomplete |
| `⌘V` / Drag & Drop | Paste or drop image as Figure (`trama-asset://`) |
| `Esc` | Close active modal or exit PDF Fullscreen |
