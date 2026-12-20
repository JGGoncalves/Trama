import { useCallback, useState } from 'react';
import type { CitationPlacement, CitationStyle } from '../../domain/citation/citationFormatter';

export type DefaultEditorViewMode = 'edit' | 'split' | 'full_document';
export type ThemePreference = 'light' | 'dark' | 'system';

export interface AppSettings {
  schemaVersion: 2;
  // Legacy v1 top-level fields kept for full backward compatibility
  defaultCitationStyle: CitationStyle;
  defaultCitationPlacement: CitationPlacement;
  defaultEditorViewMode: DefaultEditorViewMode;
  editorFontSize: 14 | 15 | 16 | 18;
  showWordCount: boolean;
  // Modular v2 sections (Obsidian-inspired)
  general: {
    language: 'en' | 'pt-BR' | 'es';
    themePreference: ThemePreference;
    defaultZoomPercent: number;
  };
  workspace: {
    autoBackup: boolean;
    externalEditWarning: boolean;
    enableThumbCache: boolean;
  };
  discovery: {
    primarySource: 'openalex' | 'semantic_scholar' | 'arxiv' | 'crossref';
    autoFallbackToOpenAlex: boolean;
    duplicatePolicy: 'ask' | 'skip' | 'merge';
    citeKeyPattern: 'authorYearTitle' | 'authorYear';
  };
  notesGraph: {
    notesFolder: string;
    wikilinkFormat: '[[Title]]' | '[[id|Title]]';
    includeUncitedInGaps: boolean;
  };
  typst: {
    defaultMode: 'managed' | 'custom';
    preferOfflineAbnt: boolean;
  };
  mcp: {
    enableWriteTools: boolean;
    requireDryRun: boolean;
  };
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  schemaVersion: 2,
  defaultCitationStyle: 'apa',
  defaultCitationPlacement: 'parenthetical',
  defaultEditorViewMode: 'edit',
  editorFontSize: 15,
  showWordCount: true,
  general: {
    language: 'en',
    themePreference: 'system',
    defaultZoomPercent: 100
  },
  workspace: {
    autoBackup: true,
    externalEditWarning: true,
    enableThumbCache: true
  },
  discovery: {
    primarySource: 'openalex',
    autoFallbackToOpenAlex: true,
    duplicatePolicy: 'ask',
    citeKeyPattern: 'authorYearTitle'
  },
  notesGraph: {
    notesFolder: 'notes',
    wikilinkFormat: '[[Title]]',
    includeUncitedInGaps: true
  },
  typst: {
    defaultMode: 'managed',
    preferOfflineAbnt: true
  },
  mcp: {
    enableWriteTools: false,
    requireDryRun: true
  }
};

export const SETTINGS_STORAGE_KEY = 'trama.settings.v1';

export function migrateSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object') return DEFAULT_APP_SETTINGS;
  const parsed = raw as Partial<AppSettings>;
  return {
    schemaVersion: 2,
    defaultCitationStyle: parsed.defaultCitationStyle ?? DEFAULT_APP_SETTINGS.defaultCitationStyle,
    defaultCitationPlacement:
      parsed.defaultCitationPlacement ?? DEFAULT_APP_SETTINGS.defaultCitationPlacement,
    defaultEditorViewMode:
      parsed.defaultEditorViewMode ?? DEFAULT_APP_SETTINGS.defaultEditorViewMode,
    editorFontSize: parsed.editorFontSize ?? DEFAULT_APP_SETTINGS.editorFontSize,
    showWordCount: parsed.showWordCount ?? DEFAULT_APP_SETTINGS.showWordCount,
    general: { ...DEFAULT_APP_SETTINGS.general, ...(parsed.general ?? {}) },
    workspace: { ...DEFAULT_APP_SETTINGS.workspace, ...(parsed.workspace ?? {}) },
    discovery: { ...DEFAULT_APP_SETTINGS.discovery, ...(parsed.discovery ?? {}) },
    notesGraph: { ...DEFAULT_APP_SETTINGS.notesGraph, ...(parsed.notesGraph ?? {}) },
    typst: { ...DEFAULT_APP_SETTINGS.typst, ...(parsed.typst ?? {}) },
    mcp: { ...DEFAULT_APP_SETTINGS.mcp, ...(parsed.mcp ?? {}) }
  };
}

function loadSettings(): AppSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_APP_SETTINGS;
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_APP_SETTINGS;
    return migrateSettings(JSON.parse(raw));
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export function useAppSettings() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = migrateSettings({ ...prev, ...patch });
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      }
      return next;
    });
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_APP_SETTINGS);
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(DEFAULT_APP_SETTINGS));
    }
  }, []);

  return { settings, updateSettings, resetSettings };
}
