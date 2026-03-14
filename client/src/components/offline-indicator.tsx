import { useOnlineStatus } from "@/hooks/use-online-status";
import { useEffect, useState } from "react";
import { getPendingCount, onSyncUpdate } from "@/lib/offline-sync";
import { WifiOff, CloudOff, RefreshCw, CheckCircle } from "lucide-react";

export function OfflineIndicator() {
  const { status, isOffline, isSyncing } = useOnlineStatus();
  const [pendingCount, setPendingCount] = useState(0);
  const [showSynced, setShowSynced] = useState(false);

  useEffect(() => {
    getPendingCount().then(setPendingCount);
    const unsub = onSyncUpdate((count) => {
      if (pendingCount > 0 && count === 0) {
        setShowSynced(true);
        setTimeout(() => setShowSynced(false), 3000);
      }
      setPendingCount(count);
    });
    return unsub;
  }, []);

  if (!isOffline && !isSyncing && !showSynced && pendingCount === 0) {
    return null;
  }

  return (
    <div
      className={`flex items-center gap-2 px-3 py-1.5 text-xs font-medium transition-all ${
        isOffline
          ? "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-b border-amber-500/20"
          : isSyncing
            ? "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-b border-blue-500/20"
            : showSynced
              ? "bg-green-500/15 text-green-700 dark:text-green-400 border-b border-green-500/20"
              : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-b border-amber-500/20"
      }`}
      data-testid="offline-indicator"
    >
      {isOffline ? (
        <>
          <WifiOff className="w-3.5 h-3.5" />
          <span>Offline — changes will sync when connection returns</span>
          {pendingCount > 0 && (
            <span className="ml-auto bg-amber-500/20 rounded-full px-2 py-0.5" data-testid="text-pending-count">
              {pendingCount} pending
            </span>
          )}
        </>
      ) : isSyncing ? (
        <>
          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
          <span>Syncing {pendingCount} pending change{pendingCount !== 1 ? "s" : ""}...</span>
        </>
      ) : showSynced ? (
        <>
          <CheckCircle className="w-3.5 h-3.5" />
          <span>All changes synced</span>
        </>
      ) : pendingCount > 0 ? (
        <>
          <CloudOff className="w-3.5 h-3.5" />
          <span>{pendingCount} change{pendingCount !== 1 ? "s" : ""} pending sync</span>
        </>
      ) : null}
    </div>
  );
}
