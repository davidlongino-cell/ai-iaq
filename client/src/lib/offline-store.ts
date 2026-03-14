const DB_NAME = "hvac-pro-offline";
const DB_VERSION = 1;

const STORES = {
  cache: "cache",
  queue: "queue",
} as const;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORES.cache)) {
        db.createObjectStore(STORES.cache, { keyPath: "key" });
      }
      if (!db.objectStoreNames.contains(STORES.queue)) {
        db.createObjectStore(STORES.queue, { keyPath: "id", autoIncrement: true });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function cacheSet(key: string, data: unknown): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.cache, "readwrite");
    tx.objectStore(STORES.cache).put({ key, data, timestamp: Date.now() });
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function cacheGet<T = unknown>(key: string): Promise<{ data: T; timestamp: number } | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.cache, "readonly");
    const req = tx.objectStore(STORES.cache).get(key);
    req.onsuccess = () => {
      db.close();
      resolve(req.result ? { data: req.result.data as T, timestamp: req.result.timestamp } : null);
    };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export interface QueuedRequest {
  id?: number;
  method: string;
  url: string;
  body?: unknown;
  createdAt: number;
  description: string;
}

export async function queueAdd(item: Omit<QueuedRequest, "id">): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.queue, "readwrite");
    tx.objectStore(STORES.queue).add(item);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function queueGetAll(): Promise<QueuedRequest[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.queue, "readonly");
    const req = tx.objectStore(STORES.queue).getAll();
    req.onsuccess = () => { db.close(); resolve(req.result || []); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

export async function queueRemove(id: number): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.queue, "readwrite");
    tx.objectStore(STORES.queue).delete(id);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function queueClear(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.queue, "readwrite");
    tx.objectStore(STORES.queue).clear();
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

export async function queueCount(): Promise<number> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES.queue, "readonly");
    const req = tx.objectStore(STORES.queue).count();
    req.onsuccess = () => { db.close(); resolve(req.result); };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

const CACHEABLE_PATTERNS = [
  /^\/api\/customers$/,
  /^\/api\/sessions\?slim=true$/,
  /^\/api\/sessions\/[^/]+$/,
  /^\/api\/customers\/[^/]+$/,
  /^\/api\/customers\/[^/]+\/equipment$/,
  /^\/api\/dashboard\/summary$/,
  /^\/api\/reports$/,
  /^\/api\/reports\/[^/]+$/,
  /^\/api\/sessions\/[^/]+\/readings$/,
  /^\/api\/sessions\/[^/]+\/diagnostics$/,
];

export function isCacheableUrl(url: string): boolean {
  const path = url.replace(/^https?:\/\/[^/]+/, "");
  return CACHEABLE_PATTERNS.some(p => p.test(path));
}

const QUEUEABLE_PATTERNS = [
  { pattern: /^POST \/api\/sessions$/, desc: "Create session" },
  { pattern: /^POST \/api\/sessions\/[^/]+\/readings$/, desc: "Save reading" },
  { pattern: /^POST \/api\/sessions\/[^/]+\/report$/, desc: "Generate report" },
  { pattern: /^PATCH \/api\/sessions\/[^/]+$/, desc: "Update session" },
  { pattern: /^POST \/api\/customers$/, desc: "Create customer" },
  { pattern: /^PATCH \/api\/customers\/[^/]+$/, desc: "Update customer" },
];

export function getQueueDescription(method: string, url: string): string | null {
  const path = url.replace(/^https?:\/\/[^/]+/, "");
  const key = `${method} ${path}`;
  const match = QUEUEABLE_PATTERNS.find(q => q.pattern.test(key));
  return match ? match.desc : null;
}
