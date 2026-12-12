import type { ResearchProject } from '../../domain/entities/types';
import type { ProjectStorageAdapter } from '../ports/storage';

export class MemoryStorageAdapter implements ProjectStorageAdapter {
  readonly kind = 'memory' as const;
  private snapshot: ResearchProject | null;

  constructor(initialProject: ResearchProject | null = null) {
    this.snapshot = initialProject ? structuredClone(initialProject) : null;
  }

  async load(): Promise<ResearchProject | null> {
    return this.snapshot ? structuredClone(this.snapshot) : null;
  }

  async save(project: ResearchProject): Promise<void> {
    this.snapshot = structuredClone(project);
  }

  async clear(): Promise<void> {
    this.snapshot = null;
  }
}
