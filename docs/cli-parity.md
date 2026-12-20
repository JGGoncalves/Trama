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
| Library | Query / filter / duplicate count & merge | `trama_library_query` / `trama_library_merge` | Total | Query + safe merge with `dryRun`, lock `wx`, snapshot |
| Library | Import `.bib` / RIS / PDF metadata | `trama_reference_import_preview` / `trama_reference_import_apply` | Total | Atomic lock (`wx`), snapshot backup, `dryRun` |
| PDF Reader | Scroll, zoom, Fit Width, fullscreen, area crop | — | UI-only | Requires visual PDF canvas |
| Notes & Synthesis | Search notes & matrix | `trama_notes_search` / `trama_notes_matrix` | Total | Read-only search + Markdown synthesis table |
| Notes & Synthesis | Create / update atomic note | `trama_note_upsert` | Total | Atomic lock (`wx`), snapshot backup, `dryRun` |
| Knowledge Graph | Research Gaps & outline | `trama_gaps_list` / `trama_outline_from_gaps` | Total | Low-degree concepts (`<= 1`) + section outline suggestions |
| Editor & Export | Inspect / update manuscript sections | `trama_manuscript_section_inspect` / `trama_manuscript_section_update` | Total | Atomic lock (`wx`), snapshot backup, `dryRun` |
| Editor & Export | Validate & compile Typst PDF | `trama_export_validate` / `trama_export_typst` | Total | Writes `exports/trama-typst-output.pdf`, protects `trama-custom.typ` |
| Editor & Export | Manuscript lint (citations & orphans) | `trama_manuscript_lint` | Total | Flags sections without citations and orphan `[@citeKey]` |
| Editor & Export | Advisor / Banca review (read-only) | `trama_reviewer_critique` | Total | Read-only critique: uncited sections, orphan citeKeys, direct quotes without page, weak concepts |
| Workspace & Settings | Status, lock check, `trama-custom.typ`, output PDF | `trama_workspace_status` / `trama-cli doctor` | Total | Includes `.trama/cli.lock` & `.trama/mcp-audit.jsonl` |
| Workspace & Settings | Snapshots & restore | `trama_snapshot_list` / `trama_snapshot_restore` | Total | Lists `.trama/snapshot-*.json`, safe restore with `dryRun` & lock |
| Workspace & Settings | CLI/MCP parity contract | `trama_parity_check` | Total | Verifies every `MCP_TOOLS` entry is documented here |
| Workspace & Settings | Pure browser IndexedDB workspace | — | UI-only | CLI/MCP operate on disk workspaces only |

## Release Gate
Every new domain feature in Trama must update this table — either exposing a CLI/MCP equivalent or explicitly marking it `UI-only` with justification.
