import { savePdfForReference } from './pdfStorage';

interface TauriInternals {
  invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: TauriInternals;
  }
}

function getTauriInternals(): TauriInternals | null {
  if (typeof window === 'undefined') return null;
  return window.__TAURI_INTERNALS__ ?? null;
}

export async function listDesktopWorkspacePdfs(): Promise<string[]> {
  const tauri = getTauriInternals();
  if (!tauri) return [];
  try {
    return await tauri.invoke<string[]>('list_workspace_pdfs');
  } catch (err) {
    console.warn('[desktopBridge] list_workspace_pdfs failed:', err);
    return [];
  }
}

export function isTauriDesktop(): boolean {
  return getTauriInternals() !== null;
}

export function getTauriBridge(): TauriInternals | null {
  return getTauriInternals();
}

export async function getDesktopWorkspacePath(): Promise<string | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  return tauri.invoke<string>('get_workspace_path');
}

export async function openDesktopWorkspaceFolder(): Promise<void> {
  const tauri = getTauriInternals();
  if (!tauri) return;
  await tauri.invoke<void>('open_workspace_folder');
}

export async function pickDesktopWorkspaceFolder(): Promise<string | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  return tauri.invoke<string | null>('pick_workspace_folder');
}

export async function setDesktopActiveProject(projectName: string): Promise<void> {
  const tauri = getTauriInternals();
  if (!tauri) return;
  await tauri.invoke<string>('set_active_project_folder', { projectName });
}

export async function renameDesktopWorkspaceFolder(
  oldName: string,
  newName: string
): Promise<void> {
  const tauri = getTauriInternals();
  if (!tauri) return;
  try {
    await tauri.invoke<void>('rename_workspace_folder', { oldName, newName });
  } catch (err) {
    console.warn('[desktopBridge] rename_workspace_folder failed, falling back to setDesktopActiveProject:', err);
    await setDesktopActiveProject(newName);
  }
}

export async function deleteDesktopWorkspaceFolder(projectName: string): Promise<void> {
  const tauri = getTauriInternals();
  if (!tauri) return;
  try {
    await tauri.invoke<void>('delete_workspace_folder', { projectName });
  } catch (err) {
    console.warn('[desktopBridge] delete_workspace_folder failed:', err);
  }
}

export async function saveDesktopFileWithDialog(
  defaultName: string,
  content: string | Blob | Uint8Array
): Promise<string | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  let bytes: Uint8Array;
  if (typeof content === 'string') {
    bytes = new TextEncoder().encode(content);
  } else if (content instanceof Blob) {
    bytes = new Uint8Array(await content.arrayBuffer());
  } else {
    bytes = content;
  }
  return tauri.invoke<string | null>('save_file_with_dialog', {
    defaultName,
    bytes: Array.from(bytes)
  });
}

export async function printDesktopOrWebWindow(): Promise<void> {
  const tauri = getTauriInternals();
  if (tauri) {
    await tauri.invoke<void>('print_current_window');
    return;
  }
  window.print();
}

export async function desktopAwareFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const tauri = getTauriInternals();
  if (tauri && (!init?.method || init.method.toUpperCase() === 'GET')) {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const text = await tauri.invoke<string>('http_get_text', { url });
    return new Response(text, { status: 200, statusText: 'OK' });
  }
  return fetch(input, init);
}

export async function downloadOpenAccessPdf(
  referenceId: string,
  citeKey: string,
  pdfUrl: string
): Promise<{ fileName: string; mode: 'tauri' | 'web' }> {
  const fileName = `${citeKey}.pdf`;
  const tauri = getTauriInternals();

  if (tauri) {
    const bytes = await tauri.invoke<number[]>('download_pdf_to_workspace', {
      referenceId,
      fileName,
      url: pdfUrl
    });
    const buffer = new Uint8Array(bytes).buffer;
    await savePdfForReference(referenceId, fileName, buffer);
    return { fileName, mode: 'tauri' };
  }

  // Browser mode: attempt CORS-enabled direct fetch of Open Access PDF
  const res = await fetch(pdfUrl);
  if (!res.ok) {
    throw new Error(`Server returned ${res.status}.`);
  }
  const buffer = await res.arrayBuffer();
  const header = new TextDecoder().decode(new Uint8Array(buffer.slice(0, 5)));
  if (!header.startsWith('%PDF')) {
    throw new Error('URL did not return a direct PDF binary (browser CORS or HTML landing page).');
  }
  await savePdfForReference(referenceId, fileName, buffer);
  return { fileName, mode: 'web' };
}

export interface PublishingEnginesStatus {
  typst: string | null;
}

export async function getDesktopPublishingEngines(): Promise<PublishingEnginesStatus | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  return tauri.invoke<PublishingEnginesStatus>('get_publishing_engines');
}

export async function fetchDesktopRemotePdfBytes(url: string): Promise<ArrayBuffer | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  const bytes = await tauri.invoke<number[]>('fetch_remote_pdf_bytes', { url });
  return new Uint8Array(bytes).buffer;
}

export async function readDesktopThumbnailCache(cacheKey: string): Promise<string | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  try {
    return await tauri.invoke<string | null>('read_thumbnail_cache', { cacheKey });
  } catch (err) {
    console.warn('[desktopBridge] read_thumbnail_cache failed:', err);
    return null;
  }
}

export async function writeDesktopThumbnailCache(
  cacheKey: string,
  dataUrl: string
): Promise<void> {
  const tauri = getTauriInternals();
  if (!tauri) return;
  try {
    await tauri.invoke<void>('write_thumbnail_cache', { cacheKey, dataUrl });
  } catch (err) {
    console.warn('[desktopBridge] write_thumbnail_cache failed:', err);
  }
}

export async function openExternalUrl(url: string): Promise<void> {
  const tauri = getTauriInternals();
  if (tauri) {
    await tauri.invoke<void>('open_external_url', { url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export async function readDesktopCustomTypst(fallbackTypContent: string): Promise<string | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  return tauri.invoke<string>('read_custom_typst_file', { fallbackTypContent });
}

export async function writeDesktopCustomTypst(content: string): Promise<boolean> {
  const tauri = getTauriInternals();
  if (!tauri) return false;
  await tauri.invoke<void>('write_custom_typst_file', { content });
  return true;
}

export async function compileDesktopTypstToPdf(
  typContent: string,
  bibContent: string,
  defaultName: string,
  useCustomTypst?: boolean
): Promise<{ ok: boolean; saved_path: string | null; message: string } | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  return tauri.invoke<{ ok: boolean; saved_path: string | null; message: string }>(
    'compile_typst_to_pdf',
    { typContent, bibContent, defaultName, useCustomTypst }
  );
}

export async function previewDesktopTypstPdf(
  typContent: string,
  bibContent: string,
  useCustomTypst?: boolean
): Promise<{ ok: boolean; saved_path: string | null; message: string } | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  return tauri.invoke<{ ok: boolean; saved_path: string | null; message: string }>(
    'preview_typst_pdf',
    { typContent, bibContent, useCustomTypst }
  );
}

export interface HayagrivaFormatResult {
  ok: boolean;
  bibliography: string[];
  inline_citations: Record<string, string>;
  yaml: string | null;
  message: string;
}

export async function formatDesktopBibliographyHayagriva(
  bibContent: string,
  styleId: string,
  citeKeys: string[],
  locale?: string
): Promise<HayagrivaFormatResult | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  return tauri.invoke<HayagrivaFormatResult>('format_bibliography_hayagriva', {
    bibContent,
    styleId,
    citeKeys,
    locale: locale ?? null
  });
}

export async function saveDesktopImageAsset(
  fileName: string,
  bytes: ArrayBuffer
): Promise<string | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  return tauri.invoke<string>('save_image_bytes', {
    fileName,
    bytes: Array.from(new Uint8Array(bytes))
  });
}

export async function readDesktopImageAsset(fileName: string): Promise<ArrayBuffer | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  const bytes = await tauri.invoke<number[]>('read_image_bytes', { fileName });
  return new Uint8Array(bytes).buffer;
}

export async function setDesktopWindowFullscreen(fullscreen: boolean): Promise<boolean> {
  const tauri = getTauriInternals();
  if (!tauri) return false;
  await tauri.invoke('set_window_fullscreen', { fullscreen });
  return true;
}
