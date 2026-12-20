import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface StructuredCliError {
  ok: false;
  error: {
    code: string;
    message: string;
    file?: string;
    field?: string;
    line?: number;
  };
}

export class CliError extends Error {
  readonly code: string;
  readonly file?: string;
  readonly field?: string;
  readonly line?: number;

  constructor(
    code: string,
    message: string,
    details?: { file?: string; field?: string; line?: number }
  ) {
    super(message);
    this.name = 'CliError';
    this.code = code;
    this.file = details?.file;
    this.field = details?.field;
    this.line = details?.line;
  }

  toJSON(): StructuredCliError {
    return {
      ok: false,
      error: {
        code: this.code,
        message: this.message,
        ...(this.file ? { file: this.file } : {}),
        ...(this.field ? { field: this.field } : {}),
        ...(typeof this.line === 'number' ? { line: this.line } : {})
      }
    };
  }
}

export function formatCliError(err: unknown): StructuredCliError {
  if (err instanceof CliError) return err.toJSON();
  const message = err instanceof Error ? err.message : String(err);
  return {
    ok: false,
    error: {
      code: 'INTERNAL_ERROR',
      message
    }
  };
}

export function sanitizeFileName(fileName: string): string {
  if (
    !fileName ||
    fileName.trim().length === 0 ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName.includes('..')
  ) {
    throw new CliError('INVALID_FILE_NAME', `Invalid file name: ${fileName}`, {
      field: 'fileName'
    });
  }
  return fileName;
}

export function validateWorkspacePath(workspacePath: string): string {
  if (!workspacePath || workspacePath.trim().length === 0) {
    throw new CliError('MISSING_WORKSPACE_PATH', 'Explicit workspace_path is required.', {
      field: 'workspace_path'
    });
  }
  const segments = workspacePath.split(/[\\/]+/);
  if (segments.includes('..')) {
    throw new CliError(
      'PATH_TRAVERSAL_BLOCKED',
      `Path traversal is not allowed in workspace_path: ${workspacePath}`,
      { field: 'workspace_path', file: workspacePath }
    );
  }
  return path.resolve(workspacePath);
}

export function resolveSafeChild(workspaceRoot: string, relativeFile: string): string {
  const safeName = sanitizeFileName(relativeFile);
  const root = path.resolve(workspaceRoot);
  const resolved = path.resolve(root, safeName);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new CliError(
      'PATH_TRAVERSAL_BLOCKED',
      `Resolved path escapes workspace root: ${relativeFile}`,
      { field: 'relativeFile', file: relativeFile }
    );
  }
  return resolved;
}

export interface LockCheckResult {
  locked: boolean;
  lockFile: string;
  holder?: string;
}

export interface LockPayload {
  pid: number;
  host: string;
  startedAt: string;
  lastHeartbeatAt: string;
  tool: string;
  mode: 'dry-run' | 'apply';
}

function appendAudit(workspaceRoot: string, event: string, detail: Record<string, unknown>): void {
  try {
    const auditFile = path.join(path.resolve(workspaceRoot), '.trama', 'mcp-audit.jsonl');
    fs.mkdirSync(path.dirname(auditFile), { recursive: true });
    fs.appendFileSync(
      auditFile,
      JSON.stringify({ at: new Date().toISOString(), event, ...detail }) + '\n',
      'utf8'
    );
  } catch {
    // Non-fatal audit append
  }
}

function isPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code !== 'ESRCH';
  }
}

export function acquireWorkspaceLock(
  workspaceRoot: string,
  options: {
    tool: string;
    mode: 'dry-run' | 'apply';
    forceUnlock?: boolean;
    staleTtlMs?: number;
    heartbeatIntervalMs?: number;
  }
): { lockFile: string; payload: LockPayload; release: () => void } {
  const root = path.resolve(workspaceRoot);
  const lockFile = path.join(root, '.trama', 'cli.lock');
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  const now = new Date().toISOString();
  const payload: LockPayload = {
    pid: process.pid,
    host: os.hostname(),
    startedAt: now,
    lastHeartbeatAt: now,
    tool: options.tool,
    mode: options.mode
  };
  const ttlMs = options.staleTtlMs ?? 3 * 60 * 1000;

  const tryCreate = (): boolean => {
    try {
      const fd = fs.openSync(lockFile, 'wx');
      fs.writeSync(fd, JSON.stringify(payload, null, 2));
      fs.closeSync(fd);
      appendAudit(root, 'lock_acquired', { pid: payload.pid, tool: payload.tool, mode: payload.mode });
      return true;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw err;
    }
  };

  if (!tryCreate()) {
    let existing: Partial<LockPayload> = {};
    try {
      existing = JSON.parse(fs.readFileSync(lockFile, 'utf8')) as Partial<LockPayload>;
    } catch {
      existing = {};
    }
    const deadSameHost =
      existing.host === os.hostname() && typeof existing.pid === 'number' && !isPidAlive(existing.pid);
    const expired =
      typeof existing.lastHeartbeatAt === 'string' &&
      Date.now() - Date.parse(existing.lastHeartbeatAt) > ttlMs;

    if (deadSameHost || (expired && options.forceUnlock)) {
      fs.rmSync(lockFile, { force: true });
      appendAudit(root, 'lock_stale_recovered', {
        previousPid: existing.pid,
        deadSameHost,
        expired
      });
      if (!tryCreate()) {
        appendAudit(root, 'lock_denied', { tool: options.tool, reason: 'contention' });
        throw new CliError('WORKSPACE_LOCKED', `Workspace lock contention at ${lockFile}`, {
          file: lockFile
        });
      }
    } else {
      appendAudit(root, 'lock_denied', { tool: options.tool, existingPid: existing.pid });
      throw new CliError(
        'WORKSPACE_LOCKED',
        `Workspace is locked by pid ${existing.pid ?? 'unknown'} (${lockFile}).`,
        { file: lockFile }
      );
    }
  }

  let heartbeat: ReturnType<typeof setInterval> | undefined;
  if (options.heartbeatIntervalMs && options.heartbeatIntervalMs > 0) {
    heartbeat = setInterval(() => {
      try {
        payload.lastHeartbeatAt = new Date().toISOString();
        fs.writeFileSync(lockFile, JSON.stringify(payload, null, 2), 'utf8');
      } catch {
        // Ignore transient heartbeat write failure
      }
    }, options.heartbeatIntervalMs);
    if (typeof heartbeat.unref === 'function') heartbeat.unref();
  }

  return {
    lockFile,
    payload,
    release: () => {
      if (heartbeat) clearInterval(heartbeat);
      try {
        fs.rmSync(lockFile, { force: true });
        appendAudit(root, 'lock_released', { pid: payload.pid, tool: payload.tool });
      } catch {
        // Ignore cleanup failure
      }
    }
  };
}

export function checkWorkspaceLock(workspaceRoot: string): LockCheckResult {
  const lockFile = path.join(path.resolve(workspaceRoot), '.trama', 'cli.lock');
  if (!fs.existsSync(lockFile)) {
    return { locked: false, lockFile };
  }
  const holder = fs.readFileSync(lockFile, 'utf8').trim();
  return { locked: true, lockFile, holder };
}
