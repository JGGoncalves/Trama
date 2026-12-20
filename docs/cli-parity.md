# Trama CLI / MCP Parity Matrix

This document tracks functional parity between the Trama UI (Desktop/Browser) and `trama-cli` / MCP (`src/cli/tramaCli.ts`, bundled to `dist-cli/trama-cli.mjs`).

## Status legend
- **Total**: full equivalent exists and reuses `src/domain/`.
- **Partial**: read/preview or subset exists; write/full flow still missing.
- **UI-only**: inherently visual or browser-only (IndexedDB, PDF canvas coordinates, layout/zoom).
- **Missing**: not yet exposed in CLI/MCP.

| Module | Feature | CLI / MCP equivalent | Status | Missing op / Acceptance criteria |
| --- | --- | --- | --- | --- |
| Discover | Multi-source search (OpenAlex, arXiv, Crossref/Unpaywall, S2) | — | Missing | Start with OpenAlex / Crossref read-only search with explicit cache & rate-limit |
| Library | Query / filter / duplicate count | `trama_library_query` | Partial | Missing write ops: `merge` duplicates and `screening` status update |
| Library | Import `.bib` / RIS / PDF metadata | `trama_reference_import_preview` | Partial | Missing write op: `import-apply` (with snapshot + lock + `dryRun`) |
| PDF Reader | Scroll, zoom, Fit Width, fullscreen, area crop | — | UI-only | Requires visual PDF canvas |
| Notes & Synthesis | Search notes | `trama_notes_search` | Partial | Missing write op: Markdown synthesis matrix export (`notes matrix --format md`) |
| Notes & Synthesis | Create / update atomic note | `trama_note_upsert` | Total | Atomic lock (`wx`), snapshot backup, `dryRun` |
| Knowledge Graph | Research Gaps | `trama_gaps_list` / `trama-cli gaps` | Partial | Missing write op: `outline-from-gaps` (suggest section outline from low-degree concepts) |
| Editor & Export | Inspect manuscript sections | `trama_manuscript_section_inspect` | Total | Read-only section listing/filter |
| Editor & Export | Validate Typst + BibTeX export | `trama_export_validate` / `trama-cli export-check` | Total | Reuses `exportProjectToTypst` & `exportReferencesToBibTeX` |
| Workspace & Settings | Status, lock check, `trama-custom.typ`, output PDF | `trama_workspace_status` / `trama-cli doctor` | Total | Includes `.trama/cli.lock` & `.trama/mcp-audit.jsonl` |
| Workspace & Settings | Pure browser IndexedDB workspace | — | UI-only | CLI/MCP operate on disk workspaces only |

## Release Gate
Every new domain feature in Trama must update this table — either exposing a CLI/MCP equivalent or explicitly marking it `UI-only` with justification.
