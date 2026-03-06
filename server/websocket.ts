import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";

const sessionViewers = new Map<string, Set<WebSocket>>();
const authorizedSessions = new Set<string>();
const sessionBroadcasters = new Map<string, WebSocket>();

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
    let role: "viewer" | "broadcaster" = "viewer";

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
            if (role === "broadcaster") {
              sessionBroadcasters.delete(subscribedSession);
              broadcastToSession(subscribedSession, { type: "camera_available", available: false });
            }
            const oldViewers = sessionViewers.get(subscribedSession);
            if (oldViewers && oldViewers.size > 0) {
              broadcastToSession(subscribedSession, { type: "viewers", count: oldViewers.size });
            } else if (oldViewers) {
              sessionViewers.delete(subscribedSession);
            }
          }

          subscribedSession = msg.sessionId;
          role = msg.role === "broadcaster" ? "broadcaster" : "viewer";

          if (!sessionViewers.has(msg.sessionId)) {
            sessionViewers.set(msg.sessionId, new Set());
          }
          sessionViewers.get(msg.sessionId)!.add(ws);

          if (role === "broadcaster") {
            sessionBroadcasters.set(msg.sessionId, ws);
            broadcastToSession(msg.sessionId, { type: "camera_available", available: true });
          }

          const viewerCount = sessionViewers.get(msg.sessionId)!.size;
          broadcastToSession(msg.sessionId, { type: "viewers", count: viewerCount });

          if (role === "viewer" && sessionBroadcasters.has(msg.sessionId)) {
            ws.send(JSON.stringify({ type: "camera_available", available: true }));
          }
        }

        if (msg.type === "camera_frame" && subscribedSession && role === "broadcaster") {
          const viewers = sessionViewers.get(subscribedSession);
          if (viewers) {
            const payload = JSON.stringify({ type: "camera_frame", frame: msg.frame });
            viewers.forEach((v) => {
              if (v !== ws && v.readyState === WebSocket.OPEN) {
                v.send(payload);
              }
            });
          }
        }

        if (msg.type === "camera_stopped" && subscribedSession) {
          if (role === "broadcaster") {
            sessionBroadcasters.delete(subscribedSession);
            role = "viewer";
            broadcastToSession(subscribedSession, { type: "camera_available", available: false });
          }
        }
      } catch {}
    });

    ws.on("close", () => {
      if (subscribedSession) {
        if (role === "broadcaster") {
          sessionBroadcasters.delete(subscribedSession);
          broadcastToSession(subscribedSession, { type: "camera_available", available: false });
        }

        const viewers = sessionViewers.get(subscribedSession);
        if (viewers) {
          viewers.delete(ws);
          if (viewers.size === 0) {
            sessionViewers.delete(subscribedSession);
          } else {
            broadcastToSession(subscribedSession, { type: "viewers", count: viewers.size });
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
