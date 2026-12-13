import { getTauriBridge } from './desktopBridge';

export interface StoredPdfRecord {
  referenceId: string;
  fileName: string;
  data: ArrayBuffer;
  updatedAt: string;
}

const DB_NAME = 'trama_pdf_storage_v1';
const STORE_NAME = 'pdfs';

function openPdfDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB indisponível neste ambiente.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'referenceId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Erro ao abrir IndexedDB.'));
  });
}

export async function savePdfForReference(
  referenceId: string,
  fileName: string,
  data: ArrayBuffer,
  citeKey?: string
): Promise<void> {
  const tauri = getTauriBridge();
  if (tauri) {
    const targetName = citeKey ? `${citeKey}.pdf` : fileName;
    try {
      await tauri.invoke<void>('save_pdf_bytes', {
        fileName: targetName,
        bytes: Array.from(new Uint8Array(data))
      });
    } catch {
      // Fallback to IndexedDB only
    }
  }
  const db = await openPdfDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const record: StoredPdfRecord = {
      referenceId,
      fileName,
      data,
      updatedAt: new Date().toISOString()
    };
    store.put(record);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Erro ao salvar PDF.'));
    };
  });
}

export async function loadPdfForReference(
  referenceId: string,
  citeKey?: string,
  title?: string
): Promise<StoredPdfRecord | null> {
  const tauri = getTauriBridge();
  if (tauri) {
    const candidates = [
      citeKey ? `${citeKey}.pdf` : null,
      title ? `${title.replace(/[?:/\\*<>|"]/g, '').trim()}.pdf` : null
    ].filter((v): v is string => Boolean(v));

    for (const fileName of candidates) {
      try {
        const bytes = await tauri.invoke<number[]>('read_pdf_bytes', { fileName });
        if (bytes && bytes.length > 0) {
          return {
            referenceId,
            fileName,
            data: new Uint8Array(bytes).buffer,
            updatedAt: new Date().toISOString()
          };
        }
      } catch {
        // Try next candidate
      }
    }
  }

  if (typeof indexedDB === 'undefined') return null;
  const db = await openPdfDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(referenceId);
    req.onsuccess = () => {
      db.close();
      resolve((req.result as StoredPdfRecord | undefined) ?? null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('Erro ao carregar PDF.'));
    };
  });
}

export async function listStoredPdfReferenceIds(): Promise<string[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openPdfDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAllKeys();
    req.onsuccess = () => {
      db.close();
      resolve((req.result as string[]) ?? []);
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('Erro ao listar PDFs.'));
    };
  });
}
