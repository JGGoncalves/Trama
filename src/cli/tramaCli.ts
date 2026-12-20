import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { ResearchProject, NoteCard, Reference } from '../domain/entities/types';
import { findDuplicateReference } from '../domain/validators/duplicates';
import { exportProjectToTypst, exportReferencesToBibTeX } from '../domain/export/exporters';
import { buildKnowledgeGraph } from '../domain/graph/graph';
import {
  CliError,
  acquireWorkspaceLock,
  checkWorkspaceLock,
  formatCliError,
  sanitizeFileName,
  validateWorkspacePath
} from './guardrails';

export interface McpToolResult {
  ok: boolean;
  tool: string;
  dryRun?: boolean;
  data?: unknown;
  error?: { code: string; message: string; file?: string; field?: string; line?: number };
}

export const MCP_TOOLS = [
  'trama_workspace_status',
  'trama_library_query',
  'trama_notes_search',
  'trama_notes_matrix',
  'trama_gaps_list',
  'trama_outline_from_gaps',
  'trama_export_validate',
  'trama_export_typst',
  'trama_note_upsert',
  'trama_reference_import_preview',
  'trama_reference_import_apply',
  'trama_manuscript_section_inspect',
  'trama_manuscript_section_update',
  'trama_manuscript_lint',
  'trama_snapshot_list',
  'trama_snapshot_restore',
  'trama_parity_check',
  'trama_library_merge',
  'trama_reviewer_critique'
] as const;

export function loadProjectFromWorkspace(workspacePath: string): {
  root: string;
  projectFile: string;
  project: ResearchProject;
} {
  const root = validateWorkspacePath(workspacePath);
  const candidates = [
    path.join(root, 'trama-project.json'),
    path.join(root, 'project.json')
  ];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) {
    throw new CliError(
      'PROJECT_NOT_FOUND',
      'No trama-project.json or project.json found in workspace.',
      { file: root }
    );
  }
  const raw = fs.readFileSync(found, 'utf8');
  let project: ResearchProject;
  try {
    project = JSON.parse(raw) as ResearchProject;
  } catch (err) {
    throw new CliError(
      'INVALID_PROJECT_JSON',
      `Failed to parse project JSON: ${err instanceof Error ? err.message : String(err)}`,
      { file: found }
    );
  }
  project.references = (project.references ?? []).map((r) => ({
    ...r,
    authors: r.authors ?? [],
    tags: r.tags ?? []
  }));
  project.noteCards = (project.noteCards ?? []).map((n) => ({
    ...n,
    concepts: n.concepts ?? []
  }));
  project.sections = (project.sections ?? []).map((s) => ({
    ...s,
    links: s.links ?? []
  }));
  return { root, projectFile: found, project };
}

function withLockedProjectMutation<T>(
  workspacePath: string,
  tool: string,
  forceUnlock: boolean,
  mutate: (ctx: { root: string; projectFile: string; project: ResearchProject }) => T
): { snapshotPath: string; result: T } {
  const root = validateWorkspacePath(workspacePath);
  const lock = acquireWorkspaceLock(root, { tool, mode: 'apply', forceUnlock });
  try {
    const ctx = loadProjectFromWorkspace(root);
    const snapshotPath = path.join(root, '.trama', `snapshot-${Date.now()}.json`);
    fs.mkdirSync(path.dirname(snapshotPath), { recursive: true });
    fs.writeFileSync(snapshotPath, JSON.stringify(ctx.project, null, 2), 'utf8');
    const result = mutate(ctx);
    const tmpPath = `${ctx.projectFile}.tmp-${process.pid}`;
    fs.writeFileSync(tmpPath, JSON.stringify(ctx.project, null, 2), 'utf8');
    fs.renameSync(tmpPath, ctx.projectFile);
    return { snapshotPath, result };
  } finally {
    lock.release();
  }
}

export function runMcpTool(
  tool: string,
  args: Record<string, unknown> = {},
  options?: { dryRun?: boolean }
): McpToolResult {
  const dryRun = options?.dryRun ?? (args.dryRun === true);
  try {
    const workspacePath = String(args.workspace_path ?? process.cwd());
    if (tool === 'trama_workspace_status') {
      const root = validateWorkspacePath(workspacePath);
      const lock = checkWorkspaceLock(root);
      const hasCustomTypst = fs.existsSync(path.join(root, 'editor', 'trama-custom.typ'));
      const hasOutputPdf = fs.existsSync(path.join(root, 'exports', 'trama-typst-output.pdf'));
      return {
        ok: true,
        tool,
        data: { root, lock, hasCustomTypst, hasOutputPdf }
      };
    }

    const { root, projectFile, project } = loadProjectFromWorkspace(workspacePath);

    switch (tool) {
      case 'trama_library_query': {
        const q = String(args.query ?? '').trim().toLowerCase();
        const refs = project.references.filter(
          (r) =>
            !q ||
            r.title.toLowerCase().includes(q) ||
            r.citeKey.toLowerCase().includes(q) ||
            r.authors.some((a) => a.toLowerCase().includes(q))
        );
        return {
          ok: true,
          tool,
          data: {
            total: project.references.length,
            matched: refs.length,
            duplicates: project.references.filter(
              (r, idx) => findDuplicateReference(r, project.references.slice(0, idx)) !== null
            ).length,
            references: refs.map((r) => ({
              id: r.id,
              citeKey: r.citeKey,
              title: r.title,
              year: r.year,
              venue: r.venue
            }))
          }
        };
      }

      case 'trama_notes_search': {
        const q = String(args.query ?? '').trim().toLowerCase();
        const notes = project.noteCards.filter(
          (n) =>
            !q ||
            n.content.toLowerCase().includes(q) ||
            (n.sourceQuote ?? '').toLowerCase().includes(q)
        );
        return {
          ok: true,
          tool,
          data: { total: project.noteCards.length, matched: notes.length, notes }
        };
      }

      case 'trama_notes_matrix': {
        const rows = project.noteCards.map((n) => {
          const ref = project.references.find((r) => r.id === n.referenceId);
          const cite = ref ? `@${ref.citeKey}` : '—';
          const text = n.content.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
          return `| ${cite} | ${n.type} | ${n.location || '—'} | ${text} |`;
        });
        const markdown = [
          '| Reference | Type | Location | Note |',
          '| --- | --- | --- | --- |',
          ...rows
        ].join('\n');
        return {
          ok: true,
          tool,
          data: { rowCount: rows.length, markdown }
        };
      }

      case 'trama_outline_from_gaps': {
        const graph = buildKnowledgeGraph(project);
        const degree = new Map<string, number>();
        for (const edge of graph.edges) {
          degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
          degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
        }
        const suggestedSections = graph.nodes
          .filter((n) => n.kind === 'concept' && (degree.get(n.id) ?? 0) <= 1)
          .map((n) => ({ title: `Expand: ${n.label}`, conceptId: n.id }));
        return {
          ok: true,
          tool,
          data: { count: suggestedSections.length, suggestedSections }
        };
      }

      case 'trama_reference_import_apply': {
        const citeKey = String(args.citeKey ?? '').trim();
        const title = String(args.title ?? '').trim();
        if (!citeKey || !title) {
          throw new CliError('INVALID_REFERENCE', 'citeKey and title are required.', {
            field: !citeKey ? 'citeKey' : 'title'
          });
        }
        const newRef: Reference = {
          id: String(args.id ?? `ref_${Date.now()}`),
          citeKey,
          title,
          authors: Array.isArray(args.authors) ? args.authors.map(String) : [],
          year: Number(args.year ?? new Date().getFullYear()),
          venue: String(args.venue ?? ''),
          type: 'artigo',
          tags: Array.isArray(args.tags) ? args.tags.map(String) : [],
          readingStatus: 'to_read',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        };
        if (dryRun) {
          return { ok: true, tool, dryRun: true, data: { wouldImport: newRef } };
        }
        const lock = acquireWorkspaceLock(root, { tool, mode: 'apply' });
        try {
          const snapshotPath = path.join(root, '.trama', `snapshot-${Date.now()}.json`);
          fs.mkdirSync(path.dirname(snapshotPath), { recursive: true });
          fs.writeFileSync(snapshotPath, JSON.stringify(project, null, 2), 'utf8');
          project.references.push(newRef);
          fs.writeFileSync(projectFile, JSON.stringify(project, null, 2), 'utf8');
          return { ok: true, tool, dryRun: false, data: { snapshotPath, reference: newRef } };
        } finally {
          lock.release();
        }
      }

      case 'trama_manuscript_lint': {
        const knownKeys = new Set(project.references.map((r) => r.citeKey));
        const issues: Array<{ sectionId: string; kind: string; detail: string }> = [];
        for (const sec of project.sections) {
          const text = sec.content ?? '';
          const cites = [...text.matchAll(/\[@([a-zA-Z0-9_-]+)/g)].map((m) => m[1]!);
          if (text.trim().length > 0 && cites.length === 0) {
            issues.push({
              sectionId: sec.id,
              kind: 'section_without_citation',
              detail: `Section "${sec.title}" has content but no citations.`
            });
          }
          for (const key of new Set(cites)) {
            if (!knownKeys.has(key)) {
              issues.push({
                sectionId: sec.id,
                kind: 'orphan_cite_key',
                detail: `Citation @${key} not found in project.references.`
              });
            }
          }
        }
        return {
          ok: true,
          tool,
          data: { issueCount: issues.length, issues }
        };
      }

      case 'trama_snapshot_list': {
        const tramaDir = path.join(root, '.trama');
        if (!fs.existsSync(tramaDir)) {
          return { ok: true, tool, data: { count: 0, snapshots: [] } };
        }
        const snapshots = fs
          .readdirSync(tramaDir)
          .filter((f) => f.startsWith('snapshot-') && f.endsWith('.json'))
          .sort()
          .reverse()
          .map((name) => {
            const st = fs.statSync(path.join(tramaDir, name));
            return { name, sizeBytes: st.size, mtime: st.mtime.toISOString() };
          });
        return { ok: true, tool, data: { count: snapshots.length, snapshots } };
      }

      case 'trama_snapshot_restore': {
        const name = sanitizeFileName(String(args.snapshotName ?? ''));
        if (!name.startsWith('snapshot-') || !name.endsWith('.json')) {
          throw new CliError('INVALID_SNAPSHOT', `Invalid snapshot name: ${name}`, {
            field: 'snapshotName'
          });
        }
        const snapshotPath = path.join(root, '.trama', name);
        if (!fs.existsSync(snapshotPath)) {
          throw new CliError('SNAPSHOT_NOT_FOUND', `Snapshot not found: ${name}`, {
            file: snapshotPath
          });
        }
        const restoredRaw = fs.readFileSync(snapshotPath, 'utf8');
        JSON.parse(restoredRaw); // validate JSON before touching disk
        if (dryRun) {
          return {
            ok: true,
            tool,
            dryRun: true,
            data: { wouldRestore: name, target: projectFile }
          };
        }
        const lock = acquireWorkspaceLock(root, { tool, mode: 'apply' });
        try {
          const safetyBackup = path.join(root, '.trama', `snapshot-pre-restore-${Date.now()}.json`);
          fs.writeFileSync(safetyBackup, fs.readFileSync(projectFile, 'utf8'), 'utf8');
          fs.writeFileSync(projectFile, restoredRaw, 'utf8');
          return { ok: true, tool, dryRun: false, data: { restored: name, safetyBackup } };
        } finally {
          lock.release();
        }
      }

      case 'trama_parity_check': {
        const moduleDir = path.dirname(fileURLToPath(import.meta.url));
        const parityPath = [process.cwd(), path.resolve(moduleDir, '..')]
          .map((r) => path.join(r, 'docs', 'cli-parity.md'))
          .find((p) => fs.existsSync(p));
        if (!parityPath) {
          throw new CliError('PARITY_DOC_MISSING', 'docs/cli-parity.md not found.');
        }
        const parityDoc = fs.readFileSync(parityPath, 'utf8');
        const missingTools = MCP_TOOLS.filter((t) => !parityDoc.includes(t));
        return {
          ok: missingTools.length === 0,
          tool,
          data: {
            totalTools: MCP_TOOLS.length,
            missingTools,
            parityDoc: 'docs/cli-parity.md'
          }
        };
      }

      case 'trama_reviewer_critique': {
        const knownKeys = new Set(project.references.map((r) => r.citeKey));
        const findings: Array<{ severity: 'major' | 'minor'; area: string; message: string }> = [];

        for (const sec of project.sections) {
          const text = sec.content ?? '';
          const cites = [...text.matchAll(/\[@([a-zA-Z0-9_-]+)/g)].map((m) => m[1]!);
          if (text.trim().length > 0 && cites.length === 0) {
            findings.push({
              severity: 'major',
              area: sec.title,
              message: `Section "${sec.title}" has prose without any citation.`
            });
          }
          for (const key of new Set(cites)) {
            if (!knownKeys.has(key)) {
              findings.push({
                severity: 'major',
                area: sec.title,
                message: `Orphan citation @${key} is missing from the library.`
              });
            }
          }
        }

        for (const note of project.noteCards) {
          if (note.type === 'citacao_direta' && !note.location?.trim()) {
            findings.push({
              severity: 'minor',
              area: 'Notes',
              message: `Direct quote note "${note.id}" is missing page/location.`
            });
          }
        }

        const graph = buildKnowledgeGraph(project);
        const degree = new Map<string, number>();
        for (const edge of graph.edges) {
          degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
          degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
        }
        const weakConcepts = graph.nodes
          .filter((n) => n.kind === 'concept' && (degree.get(n.id) ?? 0) <= 1)
          .map((n) => n.label);
        if (weakConcepts.length > 0) {
          findings.push({
            severity: 'minor',
            area: 'Knowledge Graph',
            message: `Under-connected concepts (${weakConcepts.length}): ${weakConcepts.slice(0, 5).join(', ')}.`
          });
        }

        const majorCount = findings.filter((f) => f.severity === 'major').length;
        return {
          ok: true,
          tool,
          data: {
            readOnly: true,
            verdict: majorCount > 0 ? 'revise' : 'ready_for_advisor',
            majorCount,
            minorCount: findings.length - majorCount,
            findings
          }
        };
      }

      case 'trama_library_merge': {
        const keepId = String(args.keepId ?? '').trim();
        const dropId = String(args.dropId ?? '').trim();
        if (!keepId || !dropId || keepId === dropId) {
          throw new CliError('INVALID_MERGE_IDS', 'Distinct keepId and dropId are required.', {
            field: 'keepId'
          });
        }
        const keepRef = project.references.find((r) => r.id === keepId);
        const dropRef = project.references.find((r) => r.id === dropId);
        if (!keepRef || !dropRef) {
          throw new CliError('REFERENCE_NOT_FOUND', 'One or both reference IDs not found.');
        }
        if (dryRun) {
          return {
            ok: true,
            tool,
            dryRun: true,
            data: { wouldKeep: keepRef.citeKey, wouldDrop: dropRef.citeKey }
          };
        }
        const { snapshotPath, result } = withLockedProjectMutation(
          workspacePath,
          tool,
          args.forceUnlock === true,
          ({ project: freshProject }) => {
            const freshKeep = freshProject.references.find((r) => r.id === keepId);
            const freshDrop = freshProject.references.find((r) => r.id === dropId);
            if (!freshKeep || !freshDrop) {
              throw new CliError('REFERENCE_NOT_FOUND', 'One or both reference IDs not found.');
            }
            freshKeep.tags = [...new Set([...(freshKeep.tags ?? []), ...(freshDrop.tags ?? [])])];
            for (const note of freshProject.noteCards) {
              if (note.referenceId === dropId) note.referenceId = keepId;
            }
            freshProject.references = freshProject.references.filter((r) => r.id !== dropId);
            return { kept: freshKeep.id, dropped: dropId };
          }
        );
        return { ok: true, tool, dryRun: false, data: { ...result, snapshotPath } };
      }

      case 'trama_manuscript_section_update': {
        const sectionId = String(args.sectionId ?? '').trim();
        const content = String(args.content ?? '');
        if (!sectionId) {
          throw new CliError('MISSING_SECTION_ID', 'sectionId is required.', { field: 'sectionId' });
        }
        const sec = project.sections.find((s) => s.id === sectionId);
        if (!sec) {
          throw new CliError('SECTION_NOT_FOUND', `Section not found: ${sectionId}`, {
            field: 'sectionId'
          });
        }
        if (dryRun) {
          return { ok: true, tool, dryRun: true, data: { sectionId, nextLength: content.length } };
        }
        const lock = acquireWorkspaceLock(root, { tool, mode: 'apply' });
        try {
          const snapshotPath = path.join(root, '.trama', `snapshot-${Date.now()}.json`);
          fs.mkdirSync(path.dirname(snapshotPath), { recursive: true });
          fs.writeFileSync(snapshotPath, JSON.stringify(project, null, 2), 'utf8');
          sec.content = content;
          if (typeof args.title === 'string' && args.title.trim()) sec.title = args.title.trim();
          fs.writeFileSync(projectFile, JSON.stringify(project, null, 2), 'utf8');
          return { ok: true, tool, dryRun: false, data: { snapshotPath, sectionId } };
        } finally {
          lock.release();
        }
      }

      case 'trama_export_typst': {
        const editorDir = path.join(root, 'editor');
        const exportsDir = path.join(root, 'exports');
        const pdfPath = path.join(exportsDir, 'trama-typst-output.pdf');
        const customTypPath = path.join(editorDir, 'trama-custom.typ');
        const managedTypPath = path.join(editorDir, 'trama-manuscript.typ');
        const bibPath = path.join(editorDir, 'trama-references.bib');
        const useCustom = args.useCustomTypst === true && fs.existsSync(customTypPath);
        const entryFile = useCustom ? 'trama-custom.typ' : 'trama-manuscript.typ';
        const typContent = exportProjectToTypst(project, 'abnt');
        const bibContent = exportReferencesToBibTeX(project.references);
        if (dryRun) {
          return {
            ok: true,
            tool,
            dryRun: true,
            data: { entryFile, pdfPath, typLength: typContent.length, bibLength: bibContent.length }
          };
        }
        const lock = acquireWorkspaceLock(root, { tool, mode: 'apply' });
        try {
          fs.mkdirSync(editorDir, { recursive: true });
          fs.mkdirSync(exportsDir, { recursive: true });
          fs.writeFileSync(bibPath, bibContent, 'utf8');
          const moduleDir = path.dirname(fileURLToPath(import.meta.url));
          const repoRootCandidates = [process.cwd(), path.resolve(moduleDir, '..')];
          const abntSrc = repoRootCandidates
            .map((r) => path.join(r, 'src-tauri', 'resources', 'abnt.csl'))
            .find((p) => fs.existsSync(p));
          const abntDst = path.join(editorDir, 'abnt.csl');
          if (abntSrc && !fs.existsSync(abntDst)) {
            fs.copyFileSync(abntSrc, abntDst);
          }
          if (!useCustom) fs.writeFileSync(managedTypPath, typContent, 'utf8');
          const bundled = repoRootCandidates
            .map((r) => path.join(r, 'src-tauri', 'binaries', 'typst-aarch64-apple-darwin'))
            .find((p) => fs.existsSync(p));
          const typstBin = bundled ?? 'typst';
          execFileSync(typstBin, ['compile', entryFile, pdfPath], { cwd: editorDir, stdio: 'pipe' });
          return { ok: true, tool, dryRun: false, data: { entryFile, pdfPath } };
        } finally {
          lock.release();
        }
      }

      case 'trama_gaps_list': {
        const graph = buildKnowledgeGraph(project);
        const degree = new Map<string, number>();
        for (const edge of graph.edges) {
          degree.set(edge.source, (degree.get(edge.source) ?? 0) + 1);
          degree.set(edge.target, (degree.get(edge.target) ?? 0) + 1);
        }
        const gaps = graph.nodes
          .filter((n) => n.kind === 'concept')
          .map((n) => ({ id: n.id, label: n.label, degree: degree.get(n.id) ?? 0 }))
          .filter((g) => g.degree <= 1)
          .sort((a, b) => a.degree - b.degree);
        return {
          ok: true,
          tool,
          data: {
            nodeCount: graph.nodes.length,
            edgeCount: graph.edges.length,
            gapCount: gaps.length,
            gaps
          }
        };
      }

      case 'trama_export_validate': {
        const typ = exportProjectToTypst(project, 'abnt');
        const bib = exportReferencesToBibTeX(project.references);
        const knownKeys = new Set(project.references.map((r) => r.citeKey));
        const usedKeys = new Set<string>();
        for (const sec of project.sections) {
          for (const m of (sec.content ?? '').matchAll(/\[@([a-zA-Z0-9_-]+)/g)) {
            if (m[1]) usedKeys.add(m[1]);
          }
        }
        const orphanCiteKeys = [...usedKeys].filter((k) => !knownKeys.has(k));
        return {
          ok: true,
          tool,
          data: {
            typLength: typ.length,
            bibLength: bib.length,
            hasBibliographyDirective: typ.includes('#bibliography('),
            customTypstProtected: fs.existsSync(path.join(root, 'editor', 'trama-custom.typ')),
            orphanCiteKeys
          }
        };
      }

      case 'trama_manuscript_section_inspect': {
        const sectionId = args.sectionId ? String(args.sectionId) : undefined;
        const sections = sectionId
          ? project.sections.filter((s) => s.id === sectionId)
          : project.sections;
        return {
          ok: true,
          tool,
          data: { count: sections.length, sections }
        };
      }

      case 'trama_reference_import_preview': {
        const title = String(args.title ?? '').trim();
        if (!title) {
          throw new CliError('MISSING_FIELD', 'title is required for import preview.', {
            field: 'title'
          });
        }
        return {
          ok: true,
          tool,
          dryRun: true,
          data: { preview: { title, year: args.year ?? null, citeKey: args.citeKey ?? null } }
        };
      }

      case 'trama_note_upsert': {
        if (!args.workspace_path) {
          throw new CliError(
            'MISSING_WORKSPACE_PATH',
            'trama_note_upsert requires an explicit workspace_path.',
            { field: 'workspace_path' }
          );
        }
        const noteId = String(args.id ?? '').trim();
        const content = String(args.content ?? '').trim();
        if (!noteId || !content) {
          throw new CliError('INVALID_NOTE_PAYLOAD', 'id and content are required.', {
            field: !noteId ? 'id' : 'content'
          });
        }
        const existing = project.noteCards.find((c) => c.id === noteId);
        const now = new Date().toISOString();
        const nextCard: NoteCard = {
          ...(existing ?? {
            id: noteId,
            referenceId: '',
            type: 'nota_analitica',
            location: '',
            concepts: [],
            createdAt: now
          }),
          id: noteId,
          referenceId:
            args.referenceId !== undefined ? String(args.referenceId) : (existing?.referenceId ?? ''),
          location: args.location !== undefined ? String(args.location) : (existing?.location ?? ''),
          content,
          updatedAt: now
        };
        if (dryRun) {
          return {
            ok: true,
            tool,
            dryRun: true,
            data: { projectFile, wouldUpsert: nextCard }
          };
        }
        const lock = acquireWorkspaceLock(root, {
          tool,
          mode: 'apply',
          forceUnlock: args.forceUnlock === true
        });
        try {
          const snapshotPath = path.join(root, '.trama', `snapshot-${Date.now()}.json`);
          fs.mkdirSync(path.dirname(snapshotPath), { recursive: true });
          fs.writeFileSync(snapshotPath, JSON.stringify(project, null, 2), 'utf8');
          const idx = project.noteCards.findIndex((c) => c.id === noteId);
          if (idx >= 0) project.noteCards[idx] = nextCard;
          else project.noteCards.push(nextCard);
          fs.writeFileSync(projectFile, JSON.stringify(project, null, 2), 'utf8');
          return {
            ok: true,
            tool,
            dryRun: false,
            data: { projectFile, snapshotPath, noteId }
          };
        } finally {
          lock.release();
        }
      }

      default:
        throw new CliError('UNKNOWN_TOOL', `Unknown MCP tool: ${tool}`, { field: 'tool' });
    }
  } catch (err) {
    return {
      ok: false,
      tool,
      dryRun,
      error: formatCliError(err).error
    };
  }
}

export async function startMcpStdioServer(): Promise<void> {
  // Transport: NDJSON (newline-delimited JSON-RPC 2.0) over stdio
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    try {
      const req = JSON.parse(line) as {
        id?: string | number | null;
        method?: string;
        params?: { name?: string; arguments?: Record<string, unknown> };
      };
      if (req.method === 'initialize') {
        process.stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: req.id ?? null,
            result: {
              protocolVersion: '2024-11-05',
              capabilities: { tools: {} },
              serverInfo: { name: 'trama-cli', version: '0.1.2-alpha' }
            }
          }) + '\n'
        );
      } else if (req.method === 'notifications/initialized') {
        continue;
      } else if (req.method === 'tools/list') {
        process.stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: req.id ?? null,
            result: { tools: MCP_TOOLS.map((name) => ({ name })) }
          }) + '\n'
        );
      } else if (req.method === 'tools/call') {
        const res = runMcpTool(req.params?.name ?? '', req.params?.arguments ?? {});
        process.stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: req.id ?? null,
            result: res
          }) + '\n'
        );
      } else {
        process.stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: req.id ?? null,
            error: { code: -32601, message: `Method not found: ${req.method}` }
          }) + '\n'
        );
      }
    } catch (err) {
      process.stdout.write(
        JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: formatCliError(err).error
        }) + '\n'
      );
    }
  }
}

export async function runCli(argv: string[]): Promise<number> {
  const [cmd, sub, ...rest] = argv;
  if (!cmd || cmd === '--help' || cmd === '-h') {
    process.stdout.write(
      [
        'trama-cli — Trama local-first QA & MCP server (NDJSON over stdio)',
        '',
        'Usage:',
        '  trama-cli mcp serve',
        '  trama-cli doctor [workspace_path]',
        '  trama-cli gaps [workspace_path]',
        '  trama-cli export-check [workspace_path]',
        '  trama-cli --version',
        ''
      ].join('\n')
    );
    return 0;
  }
  if (cmd === '--version' || cmd === '-v') {
    process.stdout.write('trama-cli 0.1.2-alpha\n');
    return 0;
  }
  if (cmd === 'mcp' && sub === 'serve') {
    const cleanup = () => process.exit(0);
    process.once('SIGINT', cleanup);
    process.once('SIGTERM', cleanup);
    await startMcpStdioServer();
    return 0;
  }
  const ws = sub ?? rest[0] ?? process.cwd();
  const toolMap: Record<string, string> = {
    doctor: 'trama_workspace_status',
    gaps: 'trama_gaps_list',
    'export-check': 'trama_export_validate'
  };
  const tool = toolMap[cmd];
  if (!tool) {
    process.stderr.write(
      JSON.stringify(formatCliError(new CliError('UNKNOWN_COMMAND', `Unknown command: ${cmd}`))) +
        '\n'
    );
    return 1;
  }
  const res = runMcpTool(tool, { workspace_path: ws });
  process.stdout.write(JSON.stringify(res, null, 2) + '\n');
  return res.ok ? 0 : 1;
}

if (
  typeof process !== 'undefined' &&
  (process.argv[1]?.endsWith('tramaCli.ts') || process.argv[1]?.endsWith('trama-cli.mjs'))
) {
  void runCli(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
