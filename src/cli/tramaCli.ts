import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import type { ResearchProject, NoteCard } from '../domain/entities/types';
import { findDuplicateReference } from '../domain/validators/duplicates';
import { exportProjectToTypst, exportReferencesToBibTeX } from '../domain/export/exporters';
import { buildKnowledgeGraph } from '../domain/graph/graph';
import {
  CliError,
  acquireWorkspaceLock,
  checkWorkspaceLock,
  formatCliError,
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
  'trama_gaps_list',
  'trama_export_validate',
  'trama_note_upsert',
  'trama_reference_import_preview',
  'trama_manuscript_section_inspect'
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
        return {
          ok: true,
          tool,
          data: {
            typLength: typ.length,
            bibLength: bib.length,
            hasBibliographyDirective: typ.includes('#bibliography('),
            customTypstProtected: fs.existsSync(path.join(root, 'editor', 'trama-custom.typ'))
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
        const nextCard: NoteCard = {
          id: noteId,
          referenceId: String(args.referenceId ?? ''),
          type: 'nota_analitica',
          content,
          location: String(args.location ?? ''),
          concepts: [],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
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
