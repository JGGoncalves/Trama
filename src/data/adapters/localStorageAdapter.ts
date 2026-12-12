import type { ResearchProject } from '../../domain/entities/types';
import { parseProjectJson, exportProjectToJson } from '../../domain/export/exporters';
import type { ProjectStorageAdapter } from '../ports/storage';

const DEFAULT_STORAGE_KEY = 'trama.research_project.v1';

export class LocalStorageAdapter implements ProjectStorageAdapter {
  readonly kind = 'localStorage' as const;
  private readonly storageKey: string;

  constructor(storageKey = DEFAULT_STORAGE_KEY) {
    this.storageKey = storageKey;
  }

  async load(): Promise<ResearchProject | null> {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    const raw = window.localStorage.getItem(this.storageKey);
    if (!raw) return null;
    try {
      return parseProjectJson(raw);
    } catch {
      return null;
    }
  }

  async save(project: ResearchProject): Promise<void> {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(this.storageKey, exportProjectToJson(project));
  }

  async clear(): Promise<void> {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.removeItem(this.storageKey);
  }
}
