import { queueGetAll, queueRemove, queueCount } from "./offline-store";
import { resolveUrl } from "./queryClient";
import { setIsSyncing, getOnlineStatus } from "@/hooks/use-online-status";

let syncInProgress = false;
const syncListeners = new Set<(pending: number) => void>();

export function onSyncUpdate(fn: (pending: number) => void) {
  syncListeners.add(fn);
  return () => syncListeners.delete(fn);
}

function notifyListeners(count: number) {
  syncListeners.forEach(fn => fn(count));
}

export async function getPendingCount(): Promise<number> {
  return queueCount();
}

export async function syncQueue(): Promise<{ synced: number; failed: number }> {
  if (syncInProgress) return { synced: 0, failed: 0 };
  if (getOnlineStatus() === "offline") return { synced: 0, failed: 0 };

  syncInProgress = true;
  setIsSyncing(true);
  let synced = 0;
  let failed = 0;

  try {
    const items = await queueGetAll();
    if (items.length === 0) {
      syncInProgress = false;
      setIsSyncing(false);
      return { synced: 0, failed: 0 };
    }

    console.log(`[offline-sync] Syncing ${items.length} queued items`);

    for (const item of items) {
      try {
        const res = await fetch(resolveUrl(item.url), {
          method: item.method,
          headers: item.body ? { "Content-Type": "application/json" } : {},
          body: item.body ? JSON.stringify(item.body) : undefined,
        });

        if (res.ok) {
          await queueRemove(item.id!);
          synced++;
          const isReading = item.url.includes("/readings");
          console.log(`[offline-sync] Synced: ${item.description}${isReading ? " (server diagnostics triggered)" : ""}`);
        } else if (res.status >= 400 && res.status < 500) {
          await queueRemove(item.id!);
          failed++;
          console.log(`[offline-sync] Dropped (${res.status}): ${item.description}`);
        } else {
          failed++;
          console.log(`[offline-sync] Retry later (${res.status}): ${item.description}`);
          break;
        }
      } catch {
        failed++;
        console.log(`[offline-sync] Network error, stopping sync`);
        break;
      }

      notifyListeners(await queueCount());
    }
  } finally {
    syncInProgress = false;
    setIsSyncing(false);
    const remaining = await queueCount();
    notifyListeners(remaining);
  }

  return { synced, failed };
}

let syncTimer: ReturnType<typeof setInterval> | null = null;

export function startAutoSync() {
  if (syncTimer) return;

  window.addEventListener("online", () => {
    console.log("[offline-sync] Back online, triggering sync");
    syncQueue();
  });

  syncTimer = setInterval(async () => {
    if (getOnlineStatus() !== "offline") {
      const count = await queueCount();
      if (count > 0) {
        syncQueue();
      }
    }
  }, 30000);

  queueCount().then(count => {
    if (count > 0 && getOnlineStatus() !== "offline") {
      syncQueue();
    }
  });
}
