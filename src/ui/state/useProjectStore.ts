import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  deleteDesktopWorkspaceFolder,
  getTauriBridge,
  renameDesktopWorkspaceFolder,
  setDesktopActiveProject
} from '../../data/adapters/desktopBridge';
import {
  createId,
  createProjectFromTemplate,
  type CreateNoteCardInput,
  type CreateReferenceInput,
  type DocumentLayoutConfig,
  type NoteCard,
  type NoteCardType,
  type NoteRelationKind,
  type ProjectTemplateKind,
  type Reference,
  type ResearchProject
} from '../../domain/entities/types';
import {
  importObsidianMarkdownFiles,
  type ObsidianImportResult,
  type ObsidianMarkdownFile
} from '../../domain/import/obsidianImporter';
import { LocalStorageAdapter } from '../../data/adapters/localStorageAdapter';
import { TauriFileAdapter } from '../../data/adapters/tauriAdapter';
import { ProjectRepository } from '../../data/repository/projectRepository';
import { importLaTeXToProject } from '../../domain/import/latexImporter';
import { createOpenAccessSampleProject } from '../../data/seed/openAccessSampleProject';

const WORKSPACE_INDEX_KEY = 'trama.workspaces.index.v1';

function readWorkspaceIndex(): Array<{ id: string; title: string }> {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(WORKSPACE_INDEX_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is { id: string; title: string } =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as { id?: unknown }).id === 'string' &&
        typeof (item as { title?: unknown }).title === 'string'
    );
  } catch {
    return [];
  }
}

export function useProjectStore() {
  const repository = useMemo(() => {
    const tauri = getTauriBridge();
    const adapter = tauri ? new TauriFileAdapter(tauri) : new LocalStorageAdapter();
    return new ProjectRepository(adapter);
  }, []);
  const [project, setProject] = useState<ResearchProject | null>(null);
  const projectRef = useRef<ResearchProject | null>(null);
  const mutationQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const [workspaces, setWorkspaces] = useState<Array<{ id: string; title: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const commitProject = useCallback((next: ResearchProject) => {
    projectRef.current = next;
    setProject(next);
  }, []);

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  const syncWorkspaceIndex = useCallback((proj: ResearchProject) => {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const list = readWorkspaceIndex();
      const filtered = list.filter((w) => w.id !== proj.id);
      const next = [{ id: proj.id, title: proj.title }, ...filtered];
      window.localStorage.setItem(WORKSPACE_INDEX_KEY, JSON.stringify(next));
      window.localStorage.setItem(`trama.workspace.${proj.id}`, JSON.stringify(proj));
      setWorkspaces(next);
    } catch {
      // Ignore QuotaExceededError so in-memory/Tauri disk state stays intact
    }
  }, []);

  /**
   * Serializes state-to-storage mutations so concurrent or sequential writes
   * always operate on the latest committed projectRef.current without stale closures.
   */
  const runMutation = useCallback(
    <T,>(task: (current: ResearchProject) => Promise<{ updated: ResearchProject; result: T }>): Promise<T | undefined> => {
      const nextPromise = mutationQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          const current = projectRef.current;
          if (!current) return undefined;
          const { updated, result } = await task(current);
          commitProject(updated);
          syncWorkspaceIndex(updated);
          return result;
        });
      mutationQueueRef.current = nextPromise;
      return nextPromise;
    },
    [commitProject, syncWorkspaceIndex]
  );

  const loadInitialWorkspace = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const loaded = await repository.loadOrSeed();
      if (typeof window !== 'undefined' && window.localStorage) {
        const savedList = readWorkspaceIndex();
        if (
          savedList.length > 0 &&
          loaded.id === 'proj_trama_mvp' &&
          !savedList.some((w) => w.id === 'proj_trama_mvp')
        ) {
          const firstRaw = window.localStorage.getItem(`trama.workspace.${savedList[0]!.id}`);
          if (firstRaw) {
            try {
              await setDesktopActiveProject(savedList[0]!.title);
              const restored = await repository.importJsonBackup(firstRaw);
              commitProject(restored);
              syncWorkspaceIndex(restored);
              setLoading(false);
              return;
            } catch {
              // Fall back to loaded project if cached workspace JSON is corrupted
            }
          }
        }
      }
      commitProject(loaded);
      syncWorkspaceIndex(loaded);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load workspace.');
    } finally {
      setLoading(false);
    }
  }, [repository, commitProject, syncWorkspaceIndex]);

  useEffect(() => {
    let active = true;
    loadInitialWorkspace().catch(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [loadInitialWorkspace]);

  const addReference = useCallback(
    async (input: CreateReferenceInput) => {
      await runMutation(async (current) => ({
        updated: await repository.addReference(current, input),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const addExistingReference = useCallback(
    async (ref: Reference): Promise<Reference | undefined> => {
      return runMutation(async (current) => {
        const updated = await repository.addExistingReference(current, ref);
        return { updated, result: updated.references[0] };
      });
    },
    [repository, runMutation]
  );

  const addReferencesBatch = useCallback(
    async (candidates: Reference[]) => {
      const res = await runMutation(async (current) => {
        const batch = await repository.addReferencesBatch(current, candidates);
        return {
          updated: batch.project,
          result: { addedCount: batch.added.length, skippedDuplicates: batch.skippedDuplicates }
        };
      });
      return res ?? { addedCount: 0, skippedDuplicates: [] };
    },
    [repository, runMutation]
  );

  const importBibTeX = useCallback(
    async (rawBib: string) => {
      const res = await runMutation(async (current) => {
        const imported = await repository.importBibTeX(current, rawBib);
        return {
          updated: imported.project,
          result: {
            addedCount: imported.addedCount,
            skippedDuplicates: imported.skippedDuplicates,
            warnings: imported.warnings
          }
        };
      });
      return (
        res ?? { addedCount: 0, skippedDuplicates: [], warnings: ['Projeto não carregado.'] }
      );
    },
    [repository, runMutation]
  );

  const removeReference = useCallback(
    async (referenceId: string) => {
      await runMutation(async (current) => ({
        updated: await repository.removeReference(current, referenceId),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const addNoteCard = useCallback(
    async (input: CreateNoteCardInput) => {
      return runMutation(async (current) => {
        const updated = await repository.addNoteCard(current, input);
        return { updated, result: updated };
      });
    },
    [repository, runMutation]
  );

  const addNoteCardAndCiteInSection = useCallback(
    async (input: CreateNoteCardInput, sectionId: string, citationMarker: string) => {
      await runMutation(async (current) => ({
        updated: await repository.addNoteCardAndCiteInSection(
          current,
          input,
          sectionId,
          citationMarker
        ),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const citeExistingCardInSection = useCallback(
    async (card: NoteCard, sectionId: string, citationMarker: string) => {
      await runMutation(async (current) => ({
        updated: await repository.citeExistingCardInSection(current, card, sectionId, citationMarker),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const updateNoteCard = useCallback(
    async (
      noteCardId: string,
      patch: {
        referenceId?: string;
        type?: NoteCardType;
        content?: string;
        observation?: string;
        location?: string;
        concepts?: string[];
      }
    ) => {
      await runMutation(async (current) => ({
        updated: await repository.updateNoteCard(current, noteCardId, patch),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const removeNoteCard = useCallback(
    async (noteCardId: string) => {
      await runMutation(async (current) => ({
        updated: await repository.removeNoteCard(current, noteCardId),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const addSection = useCallback(
    async (title: string) => {
      await runMutation(async (current) => ({
        updated: await repository.addSection(current, title),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const updateSectionContent = useCallback(
    async (sectionId: string, content: string, title?: string) => {
      await runMutation(async (current) => ({
        updated: await repository.updateSectionContent(current, sectionId, content, title),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const reorderSection = useCallback(
    async (sectionId: string, direction: 'up' | 'down') => {
      await runMutation(async (current) => ({
        updated: await repository.reorderSection(current, sectionId, direction),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const linkCitationToSection = useCallback(
    async (sectionId: string, referenceId: string, noteCardId?: string) => {
      await runMutation(async (current) => ({
        updated: await repository.linkCitationToSection(current, sectionId, referenceId, noteCardId),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const unlinkCitationFromSection = useCallback(
    async (sectionId: string, linkId: string) => {
      await runMutation(async (current) => ({
        updated: await repository.unlinkCitationFromSection(current, sectionId, linkId),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const updateReference = useCallback(
    async (referenceId: string, patch: Partial<CreateReferenceInput>) => {
      await runMutation(async (current) => ({
        updated: await repository.updateReference(current, referenceId, patch),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const importObsidianFiles = useCallback(
    async (files: ObsidianMarkdownFile[]): Promise<ObsidianImportResult> => {
      const res = await runMutation(async (current) => {
        const result = importObsidianMarkdownFiles(files, current.references);
        const updated = await repository.save({
          ...current,
          references: [...result.createdReferences, ...current.references],
          noteCards: [...result.importedCards, ...current.noteCards]
        });
        return { updated, result };
      });
      return res ?? { importedCards: [], createdReferences: [], warnings: ['Projeto não carregado.'] };
    },
    [repository, runMutation]
  );

  const importJsonBackup = useCallback(
    async (rawJson: string) => {
      const parsed = JSON.parse(rawJson) as { title?: string };
      if (parsed?.title) {
        await setDesktopActiveProject(parsed.title);
      }
      const loaded = await repository.importJsonBackup(rawJson);
      commitProject(loaded);
      syncWorkspaceIndex(loaded);
    },
    [repository, commitProject, syncWorkspaceIndex]
  );

  const resetToSeed = useCallback(async () => {
    await setDesktopActiveProject('Knowledge Management and Structured Academic Writing');
    const seeded = await repository.resetToSeed();
    commitProject(seeded);
    syncWorkspaceIndex(seeded);
  }, [repository, commitProject, syncWorkspaceIndex]);

  const updateProjectMetadata = useCallback(
    async (
      title: string,
      description?: string,
      wordTarget?: number,
      documentConfig?: DocumentLayoutConfig
    ) => {
      await runMutation(async (current) => {
        const nextTitle = title.trim() || current.title;
        if (nextTitle !== current.title) {
          await renameDesktopWorkspaceFolder(current.title, nextTitle);
        }
        const updated = await repository.updateProjectMetadata(
          current,
          nextTitle,
          description,
          wordTarget,
          documentConfig
        );
        return { updated, result: undefined };
      });
    },
    [repository, runMutation]
  );

  const removeSection = useCallback(
    async (sectionId: string) => {
      await runMutation(async (current) => ({
        updated: await repository.removeSection(current, sectionId),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const updateSectionWordTarget = useCallback(
    async (sectionId: string, wordTarget?: number) => {
      await runMutation(async (current) => ({
        updated: await repository.updateSectionWordTarget(current, sectionId, wordTarget),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const mergeDuplicateReferences = useCallback(
    async (keepRefId: string, dropRefId: string) => {
      await runMutation(async (current) => ({
        updated: await repository.mergeDuplicateReferences(current, keepRefId, dropRefId),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const restoreReferenceSnapshot = useCallback(
    async (ref: Reference, cards: NoteCard[]) => {
      await runMutation(async (current) => ({
        updated: await repository.restoreReferenceSnapshot(current, ref, cards),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const addNoteRelation = useCallback(
    async (sourceCardId: string, targetCardId: string, kind: NoteRelationKind) => {
      await runMutation(async (current) => ({
        updated: await repository.addNoteRelation(current, sourceCardId, targetCardId, kind),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const addSectionFromGraph = useCallback(
    async (title: string, selectedCardIds: string[]): Promise<string | undefined> => {
      return runMutation(async (current) => {
        const updated = await repository.addSectionFromGraph(current, title, selectedCardIds);
        const created = updated.sections[updated.sections.length - 1];
        return { updated, result: created?.id };
      });
    },
    [repository, runMutation]
  );

  const saveSectionRevision = useCallback(
    async (sectionId: string) => {
      await runMutation(async (current) => ({
        updated: await repository.saveSectionRevision(current, sectionId),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  const restoreSectionRevision = useCallback(
    async (sectionId: string, revisionId: string) => {
      await runMutation(async (current) => ({
        updated: await repository.restoreSectionRevision(current, sectionId, revisionId),
        result: undefined
      }));
    },
    [repository, runMutation]
  );

  useEffect(() => {
    if (project?.title) {
      void setDesktopActiveProject(project.title);
    }
  }, [project?.id, project?.title]);

  const createWorkspace = useCallback(
    async (title: string, template: ProjectTemplateKind) => {
      const trimmed = title.trim() || 'New Project';
      const duplicate = workspaces.some(
        (w) => w.title.trim().toLowerCase() === trimmed.toLowerCase()
      );
      if (duplicate) {
        throw new Error(`A research project named "${trimmed}" already exists.`);
      }
      await setDesktopActiveProject(trimmed);
      const fresh = createProjectFromTemplate(trimmed, template);
      const saved = await repository.save(fresh);
      commitProject(saved);
      syncWorkspaceIndex(saved);
    },
    [repository, commitProject, syncWorkspaceIndex, workspaces]
  );

  const switchWorkspace = useCallback(
    async (projectId: string) => {
      await mutationQueueRef.current.catch(() => undefined);
      if (typeof window === 'undefined' || !window.localStorage) return;
      const raw = window.localStorage.getItem(`trama.workspace.${projectId}`);
      if (!raw) {
        const meta = workspaces.find((w) => w.id === projectId);
        if (meta?.title) {
          await setDesktopActiveProject(meta.title);
          const loaded = await repository.loadOrSeed();
          commitProject(loaded);
          syncWorkspaceIndex(loaded);
        }
        return;
      }
      try {
        const parsed = JSON.parse(raw) as { title?: string };
        if (parsed.title) {
          await setDesktopActiveProject(parsed.title);
        }
      } catch {
        // ignore parse error; importJsonBackup will handle validation
      }
      const loaded = await repository.importJsonBackup(raw);
      commitProject(loaded);
      syncWorkspaceIndex(loaded);
    },
    [repository, commitProject, syncWorkspaceIndex, workspaces]
  );

  const deleteWorkspace = useCallback(
    async (projectId: string) => {
      if (typeof window === 'undefined' || !window.localStorage) return;
      if (workspaces.length <= 1) return;
      const targetMeta = workspaces.find((w) => w.id === projectId);
      window.localStorage.removeItem(`trama.workspace.${projectId}`);
      const next = workspaces.filter((w) => w.id !== projectId);
      window.localStorage.setItem(WORKSPACE_INDEX_KEY, JSON.stringify(next));
      setWorkspaces(next);
      if (targetMeta?.title) {
        await deleteDesktopWorkspaceFolder(targetMeta.title);
      }
      if (projectRef.current?.id === projectId && next[0]) {
        await switchWorkspace(next[0].id);
      }
    },
    [workspaces, switchWorkspace]
  );

  const importLaTeX = useCallback(
    async (rawTex: string) => {
      await runMutation(async (current) => {
        const parsed = importLaTeXToProject(rawTex);
        const updated = await repository.save({
          ...current,
          title: parsed.title || current.title,
          documentConfig: parsed.documentConfig,
          sections: parsed.sections
        });
        return { updated, result: undefined };
      });
    },
    [repository, runMutation]
  );

  const loadSampleWorkspace = useCallback(
    async (customTitle?: string) => {
      const seed = createOpenAccessSampleProject();
      const existing = workspaces.find((w) => w.id === seed.id);
      if (!customTitle?.trim() && existing) {
        await switchWorkspace(existing.id);
        return;
      }
      const targetTitle = customTitle?.trim() || seed.title;
      const duplicate = workspaces.some(
        (w) => w.title.trim().toLowerCase() === targetTitle.toLowerCase()
      );
      if (duplicate) {
        throw new Error(`A research project named "${targetTitle}" already exists.`);
      }
      const sample: ResearchProject = {
        ...seed,
        id: customTitle?.trim() || existing ? createId('proj') : seed.id,
        title: targetTitle
      };
      await setDesktopActiveProject(sample.title);
      const saved = await repository.save(sample);
      commitProject(saved);
      syncWorkspaceIndex(saved);
    },
    [repository, commitProject, syncWorkspaceIndex, workspaces, switchWorkspace]
  );

  return {
    project,
    workspaces,
    loading,
    loadError,
    repository,
    reloadWorkspace: loadInitialWorkspace,
    addReference,
    updateReference,
    mergeDuplicateReferences,
    restoreReferenceSnapshot,
    addExistingReference,
    addReferencesBatch,
    importBibTeX,
    removeReference,
    addNoteCard,
    addNoteCardAndCiteInSection,
    citeExistingCardInSection,
    updateNoteCard,
    removeNoteCard,
    addSection,
    removeSection,
    updateSectionWordTarget,
    updateSectionContent,
    reorderSection,
    linkCitationToSection,
    unlinkCitationFromSection,
    addNoteRelation,
    addSectionFromGraph,
    saveSectionRevision,
    restoreSectionRevision,
    createWorkspace,
    importLaTeX,
    loadSampleWorkspace,
    switchWorkspace,
    deleteWorkspace,
    importObsidianFiles,
    importJsonBackup,
    resetToSeed,
    updateProjectMetadata
  };
}
