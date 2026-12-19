import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  fetchDesktopRemotePdfBytes,
  isTauriDesktop,
  readDesktopThumbnailCache,
  writeDesktopThumbnailCache
} from '../../data/adapters/desktopBridge';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const MAX_CONCURRENT = 2;
const thumbCache = new Map<string, string>();
const inflight = new Map<string, Promise<string | null>>();

let activeCount = 0;
const queue: Array<() => void> = [];

function runWithLimit<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      activeCount += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeCount -= 1;
          const next = queue.shift();
          if (next) next();
        });
    };
    if (activeCount < MAX_CONCURRENT) start();
    else queue.push(start);
  });
}

function makeCacheKey(id: string, pdfUrl: string): string {
  const raw = `${id}_${pdfUrl}`;
  let hash = 0;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) | 0;
  }
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'ref';
  return `${safeId}_${Math.abs(hash).toString(36)}`;
}

export function getCachedPdfThumbnail(id: string): string | null {
  return thumbCache.get(id) ?? null;
}

export function loadPdfFirstPageThumbnail(id: string, pdfUrl: string): Promise<string | null> {
  if (!isTauriDesktop()) return Promise.resolve(null);
  const cached = thumbCache.get(id);
  if (cached) return Promise.resolve(cached);
  const pending = inflight.get(id);
  if (pending) return pending;

  const cacheKey = makeCacheKey(id, pdfUrl);

  const job = runWithLimit(async () => {
    // 1. Check persistent disk cache first (no network download on app restart)
    const diskCached = await readDesktopThumbnailCache(cacheKey);
    if (diskCached) {
      thumbCache.set(id, diskCached);
      return diskCached;
    }

    // 2. Try WebView fetch with 8s timeout, then fall back to Rust reqwest on CORS/network failure
    let buf: ArrayBuffer | null = null;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? window.setTimeout(() => controller.abort(), 8000) : null;
    try {
      const res = await fetch(pdfUrl, controller ? { signal: controller.signal } : undefined);
      if (!res.ok) {
        console.warn(`[pdfThumbnail] WebView HTTP ${res.status} for ${pdfUrl}`);
      } else {
        const candidate = await res.arrayBuffer();
        const head = new TextDecoder().decode(new Uint8Array(candidate.slice(0, 5)));
        if (head.startsWith('%PDF')) {
          buf = candidate;
        } else {
          console.warn(`[pdfThumbnail] Non-%PDF (HTML/landing page) from WebView for ${pdfUrl}`);
        }
      }
    } catch (err) {
      const reason = controller?.signal.aborted
        ? 'timeout (8s)'
        : err instanceof Error
          ? err.message
          : String(err);
      console.warn(`[pdfThumbnail] WebView fetch failed (${reason}) for ${pdfUrl} — trying Rust fallback`);
    } finally {
      if (timer !== null) window.clearTimeout(timer);
    }

    if (!buf) {
      try {
        buf = await fetchDesktopRemotePdfBytes(pdfUrl);
      } catch (err) {
        console.warn(
          `[pdfThumbnail] Rust fallback failed for ${pdfUrl}: ${err instanceof Error ? err.message : String(err)}`
        );
        return null;
      }
    }
    if (!buf) return null;

    // 3. Render 1st page to JPEG thumbnail and persist to disk cache
    try {
      const loadingTask = getDocument({ data: new Uint8Array(buf) });
      try {
        const pdf = await loadingTask.promise;
        const page = await pdf.getPage(1);
        const unscaled = page.getViewport({ scale: 1 });
        const scale = Math.min(136 / Math.max(1, unscaled.width), 1);
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        thumbCache.set(id, dataUrl);
        await writeDesktopThumbnailCache(cacheKey, dataUrl);
        return dataUrl;
      } finally {
        await loadingTask.destroy();
      }
    } catch (err) {
      console.warn(
        `[pdfThumbnail] PDF render failed for ${pdfUrl}: ${err instanceof Error ? err.message : String(err)}`
      );
      return null;
    } finally {
      inflight.delete(id);
    }
  });

  inflight.set(id, job);
  return job;
}
