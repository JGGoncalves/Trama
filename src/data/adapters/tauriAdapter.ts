import type { ResearchProject } from '../../domain/entities/types';
import { exportProjectToJson, parseProjectJson } from '../../domain/export/exporters';
import type { ProjectStorageAdapter } from '../ports/storage';

export interface TauriInvokeBridge {
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
}

/**
 * Adaptador para persistência em disco via Tauri v2.
 * Mantém a camada de domínio e UI isoladas das APIs nativas.
 */
export class TauriFileAdapter implements ProjectStorageAdapter {
  readonly kind = 'tauri' as const;
  private readonly bridge: TauriInvokeBridge;
  private readonly fileName: string;

  constructor(bridge: TauriInvokeBridge, fileName = 'trama-project.json') {
    this.bridge = bridge;
    this.fileName = fileName;
  }

  async load(): Promise<ResearchProject | null> {
    const raw = await this.bridge.invoke<string | null>('load_project_json', {
      fileName: this.fileName
    });
    if (!raw) return null;
    try {
      return parseProjectJson(raw);
    } catch {
      return null;
    }
  }

  async save(project: ResearchProject): Promise<void> {
    await this.bridge.invoke<void>('save_project_json', {
      fileName: this.fileName,
      payload: exportProjectToJson(project)
    });
  }

  async clear(): Promise<void> {
    await this.bridge.invoke<void>('clear_project_json', {
      fileName: this.fileName
    });
  }
}
