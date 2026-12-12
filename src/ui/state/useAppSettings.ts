import { useCallback, useState } from 'react';
import type { CitationPlacement, CitationStyle } from '../../domain/citation/citationFormatter';

export type DefaultEditorViewMode = 'edit' | 'split' | 'full_document';

export interface AppSettings {
  defaultCitationStyle: CitationStyle;
  defaultCitationPlacement: CitationPlacement;
  defaultEditorViewMode: DefaultEditorViewMode;
  editorFontSize: 14 | 15 | 16 | 18;
  showWordCount: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  defaultCitationStyle: 'apa',
  defaultCitationPlacement: 'parenthetical',
  defaultEditorViewMode: 'edit',
  editorFontSize: 15,
  showWordCount: true
};

const SETTINGS_STORAGE_KEY = 'trama.settings.v1';

function loadSettings(): AppSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return DEFAULT_APP_SETTINGS;
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_APP_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      defaultCitationStyle: parsed.defaultCitationStyle ?? DEFAULT_APP_SETTINGS.defaultCitationStyle,
      defaultCitationPlacement:
        parsed.defaultCitationPlacement ?? DEFAULT_APP_SETTINGS.defaultCitationPlacement,
      defaultEditorViewMode:
        parsed.defaultEditorViewMode ?? DEFAULT_APP_SETTINGS.defaultEditorViewMode,
      editorFontSize: parsed.editorFontSize ?? DEFAULT_APP_SETTINGS.editorFontSize,
      showWordCount: parsed.showWordCount ?? DEFAULT_APP_SETTINGS.showWordCount
    };
  } catch {
    return DEFAULT_APP_SETTINGS;
  }
}

export function useAppSettings() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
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
