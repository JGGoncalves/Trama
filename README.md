<p align="center">
  <img src="https://raw.githubusercontent.com/JGGoncalves/Trama/main/src-tauri/icons/128x128@2x.png" alt="Trama Logo" width="96" height="96" />
</p>

<h1 align="center">Trama</h1>

<p align="center">
  <strong>Local-first academic research, atomic note-taking, knowledge graph, and structured manuscript writing.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript Strict" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/badge/Tauri-v2-FFC131?style=flat-square&logo=tauri&logoColor=black" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Vitest-57%20passing-6E9F18?style=flat-square&logo=vitest&logoColor=white" alt="Vitest 57 passing" />
  <img src="https://img.shields.io/badge/Local--First-Anti--Lock--In-DE843B?style=flat-square" alt="Local-First" />
</p>

---

**Trama** connects the entire scholarly workflow in a single, distraction-free workspace — from discovering papers and annotating PDFs to synthesizing atomic notes, uncovering research gaps in an actionable knowledge graph, and drafting publication-ready manuscripts in **APA 7**, **ABNT**, **IEEE**, **Vancouver**, **Chicago**, and **MLA 9**.

---

## Core Pillars

### 1. Reference Library & Open Databases
- **Direct search & import** from **OpenAlex**, **arXiv**, **OpenLibrary (ISBN)**, and **Crossref (DOI)**.
- **Batch import/export** for **BibTeX (`.bib`)**, **RIS (`.ris`)**, and **CSL-JSON (`.csl.json`)**.
- **Duplicate detection & 1-click merge**, reading status tracking (*To Read*, *Reading*, *Noted*, *Cited*), 1–5 star relevance ratings, and reversible delete (**Undo**).
- **Automatic Open Access PDF download** into the local Desktop workspace (`workspace/library/pdfs/`).

### 2. Continuous PDF Reader & Passage Capture
- Built on **PDF.js** with continuous scrolling, zoom, page jump, and **in-PDF text search** (`Find in PDF...`).
- **Smart highlight classifier**: selecting any passage suggests whether it is a *Direct Quote*, *Paraphrase*, *Analytical Note*, *Methodology*, *Empirical Finding*, or *Counter-Argument*.
- **Save & Cite in 1 click**: formats the insertion according to the chosen card type (e.g., short inline quotes vs. >40-word block quotes, prose paraphrases, or labeled analytical notes).
- **Persistent visual highlights** on saved passages and **deep-link page jump** (*Open PDF (p. X)*) from any atomic note.

### 3. Atomic Notes & Obsidian Interoperability
- Six structured academic note types with page/location tracking, concept `#tags`, and **Citation → Paraphrase** synthesis workflow.
- **Related Notes** suggestions based on shared concepts and **Uncited only / Cited in paper** quick filter.
- **Obsidian `.md` Importer**: preview and import Markdown vaults with YAML frontmatter and `[[wikilinks]]` without locking your workflow into Obsidian.

### 4. Actionable Knowledge Graph
- Interactive SVG graph connecting **References**, **Atomic Notes**, **Concepts**, and **Sections**.
- **Visual edge semantics**: solid lines for structural links (`note → reference`, `citation → section`) and dashed lines for semantic/conceptual relations (*Corroborates*, *Contradicts*, *Expands on*, *Exemplifies*, *Precedes*).
- **Clickable Research Gaps**: click *uncited notes*, *sections without citations*, or *single-source sections* to highlight affected nodes directly on the graph.
- **Section Outline Assembly**: inspect grouped neighbors or click **Insert linked notes into section** to send structured bullet points straight to the Editor.

### 5. Structured Section Editor & Academic Norms
- **Write**, **Split (Live Preview)**, **Full Paper**, and **Focus** modes with section reordering, deletion, word targets, and live **Saved / Saving...** indicator.
- **Inline citation autocomplete** via `[` or `@`, plus **Cmd/Ctrl+Z** undo/redo stack preserved across toolbar actions and **Cmd/Ctrl+F** Find & Replace.
- **Markdown + LaTeX**: headings, bold/italic, blockquotes, lists, footnotes (`[^1]`), inline/display math (`$...$` / `$$...$$`), Markdown tables, and figures with **Drag & Drop / Ctrl+V** local asset storage (`trama-asset://` — no giant Base64 strings).
- **Automatic Figure & Table Lists** (*List of Figures* / *Lista de Figuras*, *List of Tables* / *Lista de Tabelas*) and dynamic cross-references (`[@fig:1]`, `[@tbl:1]`) adapted to **APA 7**, **ABNT**, **IEEE**, **Vancouver**, **Chicago**, and **MLA 9**.

### 6. Open Export & Anti-Lock-In
- **Word (`.docx`)** with embedded images (`ImageRun`), tables, 4 cm ABNT block quotes, and norm-formatted bibliography.
- **PDF**: instant print-to-PDF (`@media print`) + **real local LaTeX compilation** (`tectonic`, `xelatex`, `pdflatex`, `lualatex`) in Desktop mode.
- **Portable Bundle (`.zip`)**: packages `.md`, `.tex`, `.bib`, `.ris`, `.csl.json`, `.json`, and all `assets/` images in one archive.
- **Full JSON Backup & Restore** + multi-project workspaces.

---

## Architecture

Trama enforces strict separation between pure domain logic, persistence adapters, UI components, and native OS integration:

```text
src/
├── domain/          # Pure TypeScript business logic (no React/DOM/Tauri dependencies)
│   ├── assistant/   # Highlight classifier & section coherence checker
│   ├── citation/    # CSL style catalog (APA 7, ABNT, IEEE, Vancouver, Chicago, MLA 9)
│   ├── editor/      # Markdown + LaTeX parser, footnotes, tables, figures & cross-refs
│   ├── entities/    # Core domain types & factories
│   ├── export/      # .docx, .md, .tex, .bib, .json & .zip bundle exporters
│   ├── graph/       # Knowledge graph builder & research gap detector
│   ├── import/      # OpenAlex, arXiv, OpenLibrary, Crossref, BibTeX, RIS & Obsidian
│   ├── search/      # Reference & quick-citation search
│   └── validators/  # Structural & duplicate validators
├── data/            # Storage ports & adapters (LocalStorage, Memory, IndexedDB, Tauri)
├── ui/              # React 19 views, modals, settings, onboarding & theme styles
└── src-tauri/       # Minimal Rust backend for Desktop file I/O, HTTP & LaTeX compilation
```

---

## Getting Started

Trama uses an isolated local toolchain under `.toolchain/` via `./scripts/run.sh` (no global Node or Rust installation required).

```bash
# Run Web app in development mode
./scripts/run.sh dev

# Run Desktop app (Tauri v2) in development mode
./scripts/run.sh tauri dev

# Run TypeScript typecheck & Vitest suite
./scripts/run.sh typecheck
./scripts/run.sh test

# Build production bundle
./scripts/run.sh build
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `⌘K` / `Ctrl+K` | Command Palette & full project search |
| `⌘,` / `Ctrl+,` | General Settings |
| `⌘F` / `Ctrl+F` | Find & Replace in Editor |
| `⌘Z` / `⌘⇧Z` | Undo / Redo in Editor |
| `[` or `@` | Inline citation autocomplete |
| `⌘V` / Drag & Drop | Paste or drop image as Figure (`trama-asset://`) |
| `Esc` | Close active modal or exit PDF Fullscreen |
