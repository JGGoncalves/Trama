import type { ResearchProject } from '../../domain/entities/types';

export interface ProjectStorageAdapter {
  readonly kind: 'memory' | 'localStorage' | 'tauri';
  load(): Promise<ResearchProject | null>;
  save(project: ResearchProject): Promise<void>;
  clear(): Promise<void>;
}
