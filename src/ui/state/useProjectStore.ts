import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { setDesktopActiveProject } from '../../data/adapters/desktopBridge';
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
import { getTauriBridge } from '../../data/adapters/desktopBridge';
import { LocalStorageAdapter } from '../../data/adapters/localStorageAdapter';
import { TauriFileAdapter } from '../../data/adapters/tauriAdapter';
import { ProjectRepository } from '../../data/repository/projectRepository';
import { importLaTeXToProject } from '../../domain/import/latexImporter';
import { createOpenAccessSampleProject } from '../../data/seed/openAccessSampleProject';

export function useProjectStore() {
  const repository = useMemo(() => {
    const tauri = getTauriBridge();
    const adapter = tauri ? new TauriFileAdapter(tauri) : new LocalStorageAdapter();
    return new ProjectRepository(adapter);
  }, []);
  const [project, setProject] = useState<ResearchProject | null>(null);
  const projectRef = useRef<ResearchProject | null>(null);
  const [workspaces, setWorkspaces] = useState<Array<{ id: string; title: string }>>([]);
  const [loading, setLoading] = useState(true);

  const commitProject = useCallback((next: ResearchProject) => {
    projectRef.current = next;
    setProject(next);
  }, []);

  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  const syncWorkspaceIndex = useCallback((proj: ResearchProject) => {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const indexKey = 'trama.workspaces.index.v1';
    const raw = window.localStorage.getItem(indexKey);
    const list: Array<{ id: string; title: string }> = raw ? (JSON.parse(raw) as Array<{ id: string; title: string }>) : [];
    const filtered = list.filter((w) => w.id !== proj.id);
    const next = [{ id: proj.id, title: proj.title }, ...filtered];
    window.localStorage.setItem(indexKey, JSON.stringify(next));
    window.localStorage.setItem(`trama.workspace.${proj.id}`, JSON.stringify(proj));
    setWorkspaces(next);
  }, []);

  useEffect(() => {
    let active = true;
    repository.loadOrSeed().then(async (loaded) => {
      if (!active) return;
      if (typeof window !== 'undefined' && window.localStorage) {
        const rawIndex = window.localStorage.getItem('trama.workspaces.index.v1');
        const savedList: Array<{ id: string; title: string }> = rawIndex
          ? (JSON.parse(rawIndex) as Array<{ id: string; title: string }>)
          : [];
        if (
          savedList.length > 0 &&
          loaded.id === 'proj_trama_seed' &&
          !savedList.some((w) => w.id === 'proj_trama_seed')
        ) {
          const firstRaw = window.localStorage.getItem(`trama.workspace.${savedList[0]!.id}`);
          if (firstRaw) {
            await setDesktopActiveProject(savedList[0]!.title);
            const restored = await repository.importJsonBackup(firstRaw);
            if (active) {
              commitProject(restored);
              syncWorkspaceIndex(restored);
              setLoading(false);
            }
            return;
          }
        }
      }
      if (active) {
        commitProject(loaded);
        syncWorkspaceIndex(loaded);
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [repository, syncWorkspaceIndex]);

  const addReference = useCallback(
    async (input: CreateReferenceInput) => {
      if (!project) return;
      setProject(await repository.addReference(project, input));
    },
    [project, repository]
  );

  const addExistingReference = useCallback(
    async (ref: Reference) => {
      if (!project) return;
      setProject(await repository.addExistingReference(project, ref));
    },
    [project, repository]
  );

  const importBibTeX = useCallback(
    async (rawBib: string) => {
      if (!project) {
        return { addedCount: 0, skippedDuplicates: [], warnings: ['Projeto não carregado.'] };
      }
      const res = await repository.importBibTeX(project, rawBib);
      setProject(res.project);
      return {
        addedCount: res.addedCount,
        skippedDuplicates: res.skippedDuplicates,
        warnings: res.warnings
      };
    },
    [project, repository]
  );

  const removeReference = useCallback(
    async (referenceId: string) => {
      if (!project) return;
      setProject(await repository.removeReference(project, referenceId));
    },
    [project, repository]
  );

  const addNoteCard = useCallback(
    async (input: CreateNoteCardInput) => {
      if (!project) return;
      const updated = await repository.addNoteCard(project, input);
      setProject(updated);
      return updated;
    },
    [project, repository]
  );

  const addNoteCardAndCiteInSection = useCallback(
    async (input: CreateNoteCardInput, sectionId: string, citationMarker: string) => {
      if (!project) return;
      setProject(
        await repository.addNoteCardAndCiteInSection(project, input, sectionId, citationMarker)
      );
    },
    [project, repository]
  );

  const citeExistingCardInSection = useCallback(
    async (card: NoteCard, sectionId: string, citationMarker: string) => {
      if (!project) return;
      setProject(
        await repository.citeExistingCardInSection(project, card, sectionId, citationMarker)
      );
    },
    [project, repository]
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
      if (!project) return;
      setProject(await repository.updateNoteCard(project, noteCardId, patch));
    },
    [project, repository]
  );

  const removeNoteCard = useCallback(
    async (noteCardId: string) => {
      if (!project) return;
      setProject(await repository.removeNoteCard(project, noteCardId));
    },
    [project, repository]
  );

  const addSection = useCallback(
    async (title: string) => {
      if (!project) return;
      setProject(await repository.addSection(project, title));
    },
    [project, repository]
  );

  const updateSectionContent = useCallback(
    async (sectionId: string, content: string, title?: string) => {
      const current = projectRef.current;
      if (!current) return;
      const updated = await repository.updateSectionContent(current, sectionId, content, title);
      commitProject(updated);
      syncWorkspaceIndex(updated);
    },
    [repository, commitProject, syncWorkspaceIndex]
  );

  const reorderSection = useCallback(
    async (sectionId: string, direction: 'up' | 'down') => {
      const current = projectRef.current;
      if (!current) return;
      const updated = await repository.reorderSection(current, sectionId, direction);
      commitProject(updated);
      syncWorkspaceIndex(updated);
    },
    [repository, commitProject, syncWorkspaceIndex]
  );

  const linkCitationToSection = useCallback(
    async (sectionId: string, referenceId: string, noteCardId?: string) => {
      const current = projectRef.current;
      if (!current) return;
      const updated = await repository.linkCitationToSection(current, sectionId, referenceId, noteCardId);
      commitProject(updated);
      syncWorkspaceIndex(updated);
    },
    [repository, commitProject, syncWorkspaceIndex]
  );

  const unlinkCitationFromSection = useCallback(
    async (sectionId: string, linkId: string) => {
      const current = projectRef.current;
      if (!current) return;
      const updated = await repository.unlinkCitationFromSection(current, sectionId, linkId);
      commitProject(updated);
      syncWorkspaceIndex(updated);
    },
    [repository, commitProject, syncWorkspaceIndex]
  );

  const updateReference = useCallback(
    async (referenceId: string, patch: Partial<CreateReferenceInput>) => {
      const current = projectRef.current;
      if (!current) return;
      const updated = await repository.updateReference(current, referenceId, patch);
      commitProject(updated);
      syncWorkspaceIndex(updated);
    },
    [repository, commitProject, syncWorkspaceIndex]
  );

  const importObsidianFiles = useCallback(
    async (files: ObsidianMarkdownFile[]): Promise<ObsidianImportResult> => {
      if (!project) {
        return { importedCards: [], createdReferences: [], warnings: ['Projeto não carregado.'] };
      }
      const result = importObsidianMarkdownFiles(files, project.references);
      const updated = await repository.save({
        ...project,
        references: [...result.createdReferences, ...project.references],
        noteCards: [...result.importedCards, ...project.noteCards]
      });
      setProject(updated);
      return result;
    },
    [project, repository]
  );

  const importJsonBackup = useCallback(
    async (rawJson: string) => {
      const loaded = await repository.importJsonBackup(rawJson);
      setProject(loaded);
    },
    [repository]
  );

  const resetToSeed = useCallback(async () => {
    const seeded = await repository.resetToSeed();
    setProject(seeded);
    syncWorkspaceIndex(seeded);
  }, [repository, syncWorkspaceIndex]);

  const updateProjectMetadata = useCallback(
    async (
      title: string,
      description?: string,
      wordTarget?: number,
      documentConfig?: DocumentLayoutConfig
    ) => {
      const current = projectRef.current;
      if (!current) return;
      const updated = await repository.updateProjectMetadata(
        current,
        title,
        description,
        wordTarget,
        documentConfig
      );
      commitProject(updated);
      syncWorkspaceIndex(updated);
    },
    [repository, commitProject, syncWorkspaceIndex]
  );

  const removeSection = useCallback(
    async (sectionId: string) => {
      const current = projectRef.current;
      if (!current) return;
      const updated = await repository.removeSection(current, sectionId);
      commitProject(updated);
      syncWorkspaceIndex(updated);
    },
    [repository, commitProject, syncWorkspaceIndex]
  );

  const updateSectionWordTarget = useCallback(
    async (sectionId: string, wordTarget?: number) => {
      const current = projectRef.current;
      if (!current) return;
      const updated = await repository.updateSectionWordTarget(current, sectionId, wordTarget);
      commitProject(updated);
      syncWorkspaceIndex(updated);
    },
    [repository, commitProject, syncWorkspaceIndex]
  );

  const mergeDuplicateReferences = useCallback(
    async (keepRefId: string, dropRefId: string) => {
      const current = projectRef.current;
      if (!current) return;
      const updated = await repository.mergeDuplicateReferences(current, keepRefId, dropRefId);
      commitProject(updated);
      syncWorkspaceIndex(updated);
    },
    [repository, commitProject, syncWorkspaceIndex]
  );

  const restoreReferenceSnapshot = useCallback(
    async (ref: Reference, cards: NoteCard[]) => {
      const current = projectRef.current;
      if (!current) return;
      const updated = await repository.restoreReferenceSnapshot(current, ref, cards);
      commitProject(updated);
      syncWorkspaceIndex(updated);
    },
    [repository, commitProject, syncWorkspaceIndex]
  );

  const addNoteRelation = useCallback(
    async (sourceCardId: string, targetCardId: string, kind: NoteRelationKind) => {
      if (!project) return;
      const updated = await repository.addNoteRelation(project, sourceCardId, targetCardId, kind);
      setProject(updated);
      syncWorkspaceIndex(updated);
    },
    [project, repository, syncWorkspaceIndex]
  );

  const addSectionFromGraph = useCallback(
    async (title: string, selectedCardIds: string[]) => {
      if (!project) return;
      const updated = await repository.addSectionFromGraph(project, title, selectedCardIds);
      setProject(updated);
      syncWorkspaceIndex(updated);
    },
    [project, repository, syncWorkspaceIndex]
  );

  const saveSectionRevision = useCallback(
    async (sectionId: string) => {
      if (!project) return;
      setProject(await repository.saveSectionRevision(project, sectionId));
    },
    [project, repository]
  );

  const restoreSectionRevision = useCallback(
    async (sectionId: string, revisionId: string) => {
      if (!project) return;
      setProject(await repository.restoreSectionRevision(project, sectionId, revisionId));
    },
    [project, repository]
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
      setProject(saved);
      syncWorkspaceIndex(saved);
    },
    [repository, syncWorkspaceIndex, workspaces]
  );

  const switchWorkspace = useCallback(
    async (projectId: string) => {
      if (typeof window === 'undefined' || !window.localStorage) return;
      const raw = window.localStorage.getItem(`trama.workspace.${projectId}`);
      if (!raw) return;
      try {
        const parsed = JSON.parse(raw) as { title?: string };
        if (parsed.title) {
          await setDesktopActiveProject(parsed.title);
        }
      } catch {
        // ignore parse error; importJsonBackup will handle validation
      }
      const loaded = await repository.importJsonBackup(raw);
      setProject(loaded);
      syncWorkspaceIndex(loaded);
    },
    [repository, syncWorkspaceIndex]
  );

  const deleteWorkspace = useCallback(
    async (projectId: string) => {
      if (typeof window === 'undefined' || !window.localStorage) return;
      if (workspaces.length <= 1) return;
      window.localStorage.removeItem(`trama.workspace.${projectId}`);
      const next = workspaces.filter((w) => w.id !== projectId);
      window.localStorage.setItem('trama.workspaces.index.v1', JSON.stringify(next));
      setWorkspaces(next);
      if (projectRef.current?.id === projectId && next[0]) {
        await switchWorkspace(next[0].id);
      }
    },
    [workspaces, switchWorkspace]
  );

  const importLaTeX = useCallback(
    async (rawTex: string) => {
      const current = projectRef.current;
      if (!current) return;
      const parsed = importLaTeXToProject(rawTex);
      const updated = await repository.save({
        ...current,
        title: parsed.title || current.title,
        documentConfig: parsed.documentConfig,
        sections: parsed.sections
      });
      commitProject(updated);
      syncWorkspaceIndex(updated);
    },
    [repository, commitProject, syncWorkspaceIndex]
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
      const sample: ResearchProject = {
        ...seed,
        id: customTitle?.trim() || existing ? createId('proj') : seed.id,
        title: targetTitle
      };
      await setDesktopActiveProject(sample.title);
      const saved = await repository.save(sample);
      setProject(saved);
      syncWorkspaceIndex(saved);
    },
    [repository, syncWorkspaceIndex, workspaces, switchWorkspace]
  );

  return {
    project,
    workspaces,
    loading,
    repository,
    addReference,
    updateReference,
    mergeDuplicateReferences,
    restoreReferenceSnapshot,
    addExistingReference,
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
