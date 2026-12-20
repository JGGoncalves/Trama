import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CliError,
  acquireWorkspaceLock,
  formatCliError,
  resolveSafeChild,
  sanitizeFileName,
  validateWorkspacePath
} from '../src/cli/guardrails';
import { MCP_TOOLS, runMcpTool } from '../src/cli/tramaCli';
import { DEFAULT_APP_SETTINGS, migrateSettings } from '../src/ui/state/useAppSettings';

describe('trama-cli guardrails', () => {
  it('blocks empty paths and path traversal', () => {
    expect(() => validateWorkspacePath('')).toThrowError(CliError);
    expect(() => validateWorkspacePath('/tmp/../etc')).toThrowError(CliError);
    expect(() => sanitizeFileName('../secret.json')).toThrowError(CliError);
    expect(() => sanitizeFileName('a/b.json')).toThrowError(CliError);
    expect(() => sanitizeFileName('a\\b.json')).toThrowError(CliError);
    expect(() => resolveSafeChild('/tmp/trama-ws', '../escape.json')).toThrowError(CliError);
    expect(sanitizeFileName('trama-project.json')).toBe('trama-project.json');
  });

  it('serializes CliError to structured JSON', () => {
    const err = new CliError('TEST_CODE', 'Bad field', {
      file: 'notes/a.md',
      field: 'content',
      line: 12
    });
    expect(formatCliError(err)).toEqual({
      ok: false,
      error: {
        code: 'TEST_CODE',
        message: 'Bad field',
        file: 'notes/a.md',
        field: 'content',
        line: 12
      }
    });
  });
});

describe('MCP write safety (dry-run)', () => {
  it('does not modify project JSON when dryRun is true', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trama-mcp-'));
    try {
      const projectPath = path.join(tmpDir, 'trama-project.json');
      const initialProject = {
        id: 'p1',
        title: 'Test',
        references: [],
        noteCards: [],
        concepts: [],
        sections: [],
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01'
      };
      fs.writeFileSync(projectPath, JSON.stringify(initialProject, null, 2), 'utf8');

      const res = runMcpTool(
        'trama_note_upsert',
        { workspace_path: tmpDir, id: 'n1', content: 'Atomic note test' },
        { dryRun: true }
      );
      expect(res.ok).toBe(true);
      expect(res.dryRun).toBe(true);

      const after = JSON.parse(fs.readFileSync(projectPath, 'utf8'));
      expect(after.noteCards).toHaveLength(0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('acquires and releases atomic lock, writes snapshot on apply, and blocks contention', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trama-lock-'));
    try {
      const projectPath = path.join(tmpDir, 'trama-project.json');
      fs.writeFileSync(
        projectPath,
        JSON.stringify({
          id: 'p1',
          title: 'Lock Test',
          references: [],
          noteCards: [],
          concepts: [],
          sections: [],
          createdAt: '2026-01-01',
          updatedAt: '2026-01-01'
        }),
        'utf8'
      );

      const lock = acquireWorkspaceLock(tmpDir, { tool: 'test', mode: 'apply' });
      expect(() => acquireWorkspaceLock(tmpDir, { tool: 'test2', mode: 'apply' })).toThrowError(
        CliError
      );
      lock.release();

      const res = runMcpTool(
        'trama_note_upsert',
        { workspace_path: tmpDir, id: 'n1', content: 'Real write' },
        { dryRun: false }
      );
      expect(res.ok).toBe(true);
      expect(fs.existsSync(lock.lockFile)).toBe(false);
      const after = JSON.parse(fs.readFileSync(projectPath, 'utf8'));
      expect(after.noteCards).toHaveLength(1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('normalizes minimal JSON fixtures for gaps and export validation (M-01/M-02)', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trama-min-'));
    try {
      fs.writeFileSync(
        path.join(tmpDir, 'trama-project.json'),
        JSON.stringify({
          id: 'p-min',
          title: 'Minimal',
          references: [{ id: 'r1', citeKey: 'smith2024', title: 'Minimal Paper', year: 2024 }],
          sections: [{ id: 's1', title: 'Intro', order: 0, content: 'Hello [@smith2024].' }]
        }),
        'utf8'
      );
      expect(runMcpTool('trama_gaps_list', { workspace_path: tmpDir }).ok).toBe(true);
      expect(runMcpTool('trama_export_validate', { workspace_path: tmpDir }).ok).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('documents every MCP tool in docs/cli-parity.md', () => {
    const parityDoc = fs.readFileSync(
      path.resolve(process.cwd(), 'docs/cli-parity.md'),
      'utf8'
    );
    for (const tool of MCP_TOOLS) {
      expect(parityDoc).toContain(tool);
    }
  });

  it('lints orphan citeKeys, lists/restores snapshots safely, and checks parity', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'trama-alpha-'));
    try {
      const projectPath = path.join(tmpDir, 'trama-project.json');
      fs.writeFileSync(
        projectPath,
        JSON.stringify({
          id: 'p1',
          title: 'Alpha Round',
          references: [],
          sections: [
            { id: 's1', title: 'Intro', order: 0, content: 'Uncited paragraph.' },
            { id: 's2', title: 'Body', order: 1, content: 'Orphan [@missing2026].' }
          ]
        }),
        'utf8'
      );

      const lint = runMcpTool('trama_manuscript_lint', { workspace_path: tmpDir });
      expect(lint.ok).toBe(true);
      expect((lint.data as { issueCount: number }).issueCount).toBe(2);

      const writeRes = runMcpTool(
        'trama_note_upsert',
        { workspace_path: tmpDir, id: 'n1', content: 'Snapshot seed' },
        { dryRun: false }
      );
      expect(writeRes.ok).toBe(true);

      const listRes = runMcpTool('trama_snapshot_list', { workspace_path: tmpDir });
      expect(listRes.ok).toBe(true);
      const snapshots = (listRes.data as { snapshots: Array<{ name: string }> }).snapshots;
      expect(snapshots.length).toBeGreaterThanOrEqual(1);

      const badRestore = runMcpTool('trama_snapshot_restore', {
        workspace_path: tmpDir,
        snapshotName: '../escape.json',
        dryRun: true
      });
      expect(badRestore.ok).toBe(false);

      const parity = runMcpTool('trama_parity_check', { workspace_path: tmpDir });
      expect(parity.ok).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Settings v1 -> v2 migration', () => {
  it('preserves legacy v1 fields and fills v2 section defaults', () => {
    const migrated = migrateSettings({
      defaultCitationStyle: 'abnt',
      defaultCitationPlacement: 'narrative',
      defaultEditorViewMode: 'split',
      editorFontSize: 16,
      showWordCount: false
    });
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.defaultCitationStyle).toBe('abnt');
    expect(migrated.defaultCitationPlacement).toBe('narrative');
    expect(migrated.defaultEditorViewMode).toBe('split');
    expect(migrated.editorFontSize).toBe(16);
    expect(migrated.showWordCount).toBe(false);
    expect(migrated.typst.defaultMode).toBe(DEFAULT_APP_SETTINGS.typst.defaultMode);
    expect(migrated.mcp.requireDryRun).toBe(true);
  });
});
