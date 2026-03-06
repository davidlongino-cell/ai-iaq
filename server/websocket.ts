import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";

const sessionViewers = new Map<string, Set<WebSocket>>();
const authorizedSessions = new Set<string>();

let wss: WebSocketServer;

export function authorizeSession(sessionId: string) {
  authorizedSessions.add(sessionId);
}

export function revokeSession(sessionId: string) {
  authorizedSessions.delete(sessionId);
}

export function setupWebSocket(httpServer: Server) {
  wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  wss.on("connection", (ws) => {
    let subscribedSession: string | null = null;

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "subscribe" && msg.sessionId) {
          if (!authorizedSessions.has(msg.sessionId)) {
            ws.send(JSON.stringify({ type: "error", message: "Session not shared" }));
            return;
          }

          if (subscribedSession) {
            sessionViewers.get(subscribedSession)?.delete(ws);
            const oldViewers = sessionViewers.get(subscribedSession);
            if (oldViewers && oldViewers.size > 0) {
              broadcastToSession(subscribedSession, { type: "viewers", count: oldViewers.size });
            } else if (oldViewers) {
              sessionViewers.delete(subscribedSession);
            }
          }

          subscribedSession = msg.sessionId;
          if (!sessionViewers.has(msg.sessionId)) {
            sessionViewers.set(msg.sessionId, new Set());
          }
          sessionViewers.get(msg.sessionId)!.add(ws);

          const viewerCount = sessionViewers.get(msg.sessionId)!.size;
          broadcastToSession(msg.sessionId, {
            type: "viewers",
            count: viewerCount,
          });
        }
      } catch {}
    });

    ws.on("close", () => {
      if (subscribedSession) {
        const viewers = sessionViewers.get(subscribedSession);
        if (viewers) {
          viewers.delete(ws);
          if (viewers.size === 0) {
            sessionViewers.delete(subscribedSession);
          } else {
            broadcastToSession(subscribedSession, {
              type: "viewers",
              count: viewers.size,
            });
          }
        }
      }
    });
  });
}

export function broadcastToSession(sessionId: string, data: any) {
  const viewers = sessionViewers.get(sessionId);
  if (!viewers) return;
  const payload = JSON.stringify(data);
  viewers.forEach((ws) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  });
}

export function getViewerCount(sessionId: string): number {
  return sessionViewers.get(sessionId)?.size ?? 0;
}
