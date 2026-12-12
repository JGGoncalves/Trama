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
  } catch {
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

export interface DesktopLatexCompileResult {
  ok: boolean;
  engine: string | null;
  pdf_path: string | null;
  message: string;
}

export async function compileDesktopLatexToPdf(
  texContent: string,
  bibContent: string
): Promise<DesktopLatexCompileResult | null> {
  const tauri = getTauriInternals();
  if (!tauri) return null;
  return tauri.invoke<DesktopLatexCompileResult>('compile_latex_to_pdf', {
    texContent,
    bibContent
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
