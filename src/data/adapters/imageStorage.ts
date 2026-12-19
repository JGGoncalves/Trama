import {
  isTauriDesktop,
  readDesktopImageAsset,
  saveDesktopImageAsset
} from './desktopBridge';

const DB_NAME = 'trama_asset_store_v1';
const STORE_NAME = 'images';
export const TRAMA_ASSET_PREFIX = 'trama-asset://';

interface StoredImageRecord {
  id: string;
  mimeType: string;
  data: ArrayBuffer;
  createdAt: string;
}

const objectUrlCache = new Map<string, string>();
const memoryFallback = new Map<string, StoredImageRecord>();

function openAssetDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open asset DB'));
  });
}

function inferExtension(fileName: string, mimeType: string): string {
  const extMatch = /\.([a-zA-Z0-9]+)$/.exec(fileName);
  if (extMatch?.[1]) return extMatch[1].toLowerCase();
  if (mimeType.includes('png')) return 'png';
  if (mimeType.includes('jpeg') || mimeType.includes('jpg')) return 'jpg';
  if (mimeType.includes('webp')) return 'webp';
  if (mimeType.includes('gif')) return 'gif';
  if (mimeType.includes('svg')) return 'svg';
  return 'png';
}

function inferMimeFromName(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/png';
}

export async function saveImageAsset(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const mimeType = file.type || inferMimeFromName(file.name);
  const ext = inferExtension(file.name, mimeType);
  const assetId = `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}.${ext}`;

  if (isTauriDesktop()) {
    await saveDesktopImageAsset(assetId, buffer);
  }

  const record: StoredImageRecord = {
    id: assetId,
    mimeType,
    data: buffer,
    createdAt: new Date().toISOString()
  };

  try {
    const db = await openAssetDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to store image asset'));
      });
    } finally {
      db.close();
    }
  } catch {
    memoryFallback.set(assetId, record);
  }

  const blob = new Blob([buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  objectUrlCache.set(assetId, url);

  return `${TRAMA_ASSET_PREFIX}${assetId}`;
}

export async function resolveImageAssetUrl(src: string): Promise<string> {
  if (!src.startsWith(TRAMA_ASSET_PREFIX)) {
    return src;
  }

  const assetId = src.slice(TRAMA_ASSET_PREFIX.length);
  const cached = objectUrlCache.get(assetId);
  if (cached) return cached;

  try {
    const db = await openAssetDb();
    try {
      const record = await new Promise<StoredImageRecord | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(assetId);
        req.onsuccess = () => resolve(req.result as StoredImageRecord | undefined);
        req.onerror = () => reject(req.error ?? new Error('Failed to read image asset'));
      });
      if (record) {
        const url = URL.createObjectURL(new Blob([record.data], { type: record.mimeType }));
        objectUrlCache.set(assetId, url);
        return url;
      }
    } finally {
      db.close();
    }
  } catch {
    const mem = memoryFallback.get(assetId);
    if (mem) {
      const url = URL.createObjectURL(new Blob([mem.data], { type: mem.mimeType }));
      objectUrlCache.set(assetId, url);
      return url;
    }
  }

  if (isTauriDesktop()) {
    try {
      const desktopBytes = await readDesktopImageAsset(assetId);
      if (desktopBytes) {
        const url = URL.createObjectURL(
          new Blob([desktopBytes], { type: inferMimeFromName(assetId) })
        );
        objectUrlCache.set(assetId, url);
        return url;
      }
    } catch {
      // Asset missing in workspace
    }
  }

  return src;
}

export async function readImageAssetBytes(
  src: string
): Promise<{ fileName: string; mimeType: string; bytes: Uint8Array } | null> {
  if (!src.startsWith(TRAMA_ASSET_PREFIX)) return null;
  const assetId = src.slice(TRAMA_ASSET_PREFIX.length);
  const mimeType = inferMimeFromName(assetId);

  try {
    const db = await openAssetDb();
    try {
      const record = await new Promise<StoredImageRecord | undefined>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(assetId);
        req.onsuccess = () => resolve(req.result as StoredImageRecord | undefined);
        req.onerror = () => reject(req.error ?? new Error('Failed to read image asset'));
      });
      if (record) {
        return { fileName: assetId, mimeType: record.mimeType, bytes: new Uint8Array(record.data) };
      }
    } finally {
      db.close();
    }
  } catch {
    const mem = memoryFallback.get(assetId);
    if (mem) {
      return { fileName: assetId, mimeType: mem.mimeType, bytes: new Uint8Array(mem.data) };
    }
  }

  if (isTauriDesktop()) {
    try {
      const desktopBytes = await readDesktopImageAsset(assetId);
      if (desktopBytes) {
        return { fileName: assetId, mimeType, bytes: new Uint8Array(desktopBytes) };
      }
    } catch {
      return null;
    }
  }

  return null;
}

export function extractAssetUrisFromProjectTexts(texts: string[]): string[] {
  const found = new Set<string>();
  const regex = /trama-asset:\/\/([a-zA-Z0-9_.-]+)/g;
  for (const text of texts) {
    let match: RegExpExecArray | null = regex.exec(text);
    while (match !== null) {
      found.add(`${TRAMA_ASSET_PREFIX}${match[1]}`);
      match = regex.exec(text);
    }
    regex.lastIndex = 0;
  }
  return Array.from(found);
}

/**
 * Ensures any trama-asset:// images referenced in the manuscript that only exist in
 * IndexedDB/memory are materialized in <workspace>/editor/assets/ before Typst compiles.
 */
export async function syncProjectImageAssetsToDesktop(texts: string[]): Promise<void> {
  if (!isTauriDesktop()) return;
  const uris = extractAssetUrisFromProjectTexts(texts);
  for (const uri of uris) {
    const assetId = uri.slice(TRAMA_ASSET_PREFIX.length);
    try {
      const existing = await readDesktopImageAsset(assetId);
      if (existing && existing.byteLength > 0) continue;
    } catch {
      // Missing on disk — try materializing from IndexedDB/memory
    }
    const asset = await readImageAssetBytes(uri);
    if (asset && asset.bytes.byteLength > 0) {
      try {
        const copy = asset.bytes.slice().buffer;
        await saveDesktopImageAsset(asset.fileName, copy);
      } catch {
        // Ignore individual asset sync failure so compilation can report exact error
      }
    }
  }
}
