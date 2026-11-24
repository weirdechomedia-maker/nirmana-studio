import type { NirmanaDocument } from "../types/document";

const DB_NAME = "nirmana-studio";
const DB_VERSION = 1;
const STORE_NAME = "documents";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("Browser tidak mendukung IndexedDB."));
      return;
    }

    const request = window.indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const database = request.result;

      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(
      request.error ?? new Error("Gagal membuka database.")
    );
  });
}

export async function saveDocument(
  document: NirmanaDocument,
): Promise<void> {
  const database = await openDatabase();

  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      const request = transaction.objectStore(STORE_NAME).put({
        ...document,
        settings: {
          ...document.settings,
          updatedAt: new Date().toISOString(),
        },
      });

      request.onerror = () => reject(
        request.error ?? new Error("Gagal menyimpan dokumen.")
      );

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(
        transaction.error ?? new Error("Transaksi penyimpanan gagal.")
      );
      transaction.onabort = () => reject(
        transaction.error ?? new Error("Penyimpanan dibatalkan.")
      );
    });
  } finally {
    database.close();
  }
}

export async function getAllDocuments(): Promise<NirmanaDocument[]> {
  const database = await openDatabase();

  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).getAll();

      request.onsuccess = () => resolve(request.result as NirmanaDocument[]);
      request.onerror = () => reject(
        request.error ?? new Error("Gagal membaca dokumen.")
      );
    });
  } finally {
    database.close();
  }
}

export async function getDocument(
  id: string,
): Promise<NirmanaDocument | undefined> {
  const database = await openDatabase();

  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readonly");
      const request = transaction.objectStore(STORE_NAME).get(id);

      request.onsuccess = () => resolve(request.result as NirmanaDocument | undefined);
      request.onerror = () => reject(
        request.error ?? new Error("Gagal membaca dokumen.")
      );
    });
  } finally {
    database.close();
  }
}

export async function deleteDocument(id: string): Promise<void> {
  const database = await openDatabase();

  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, "readwrite");
      transaction.objectStore(STORE_NAME).delete(id);

      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(
        transaction.error ?? new Error("Gagal menghapus dokumen.")
      );
      transaction.onabort = () => reject(
        transaction.error ?? new Error("Penghapusan dibatalkan.")
      );
    });
  } finally {
    database.close();
  }
}
