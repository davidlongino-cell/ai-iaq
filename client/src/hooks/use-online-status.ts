import { useState, useEffect, useCallback } from "react";

type OnlineStatus = "online" | "offline" | "syncing";

let globalStatus: OnlineStatus = navigator.onLine ? "online" : "offline";
const listeners = new Set<(status: OnlineStatus) => void>();

function setGlobalStatus(status: OnlineStatus) {
  globalStatus = status;
  listeners.forEach(fn => fn(status));
}

export function getOnlineStatus(): OnlineStatus {
  return globalStatus;
}

export function setIsSyncing(syncing: boolean) {
  setGlobalStatus(syncing ? "syncing" : (navigator.onLine ? "online" : "offline"));
}

export function useOnlineStatus() {
  const [status, setStatus] = useState<OnlineStatus>(globalStatus);

  useEffect(() => {
    const handler = (s: OnlineStatus) => setStatus(s);
    listeners.add(handler);

    const onOnline = () => setGlobalStatus("online");
    const onOffline = () => setGlobalStatus("offline");

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    return () => {
      listeners.delete(handler);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const isOffline = status === "offline";
  const isSyncing = status === "syncing";
  const isOnline = status === "online";

  return { status, isOffline, isSyncing, isOnline };
}
