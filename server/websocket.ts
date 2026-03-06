import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";

const sessionViewers = new Map<string, Set<WebSocket>>();
const authorizedSessions = new Set<string>();
const sessionBroadcasters = new Map<string, WebSocket>();
const wsClientIds = new Map<WebSocket, string>();

let clientIdCounter = 0;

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
    const clientId = `c${++clientIdCounter}`;
    wsClientIds.set(ws, clientId);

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
          }

          const viewerCount = sessionViewers.get(msg.sessionId)!.size;
          broadcastToSession(msg.sessionId, { type: "viewers", count: viewerCount });

          ws.send(JSON.stringify({ type: "your_id", clientId }));

          if (role === "broadcaster") {
            broadcastToSession(msg.sessionId, { type: "camera_available", available: true });
          } else if (sessionBroadcasters.has(msg.sessionId)) {
            ws.send(JSON.stringify({ type: "camera_available", available: true }));
            const broadcaster = sessionBroadcasters.get(msg.sessionId)!;
            if (broadcaster.readyState === WebSocket.OPEN) {
              broadcaster.send(JSON.stringify({ type: "viewer_joined", viewerId: clientId }));
            }
          }
        }

        if (msg.type === "webrtc_offer" && subscribedSession && msg.targetId) {
          const viewers = sessionViewers.get(subscribedSession);
          if (viewers) {
            const target = findClientById(viewers, msg.targetId);
            if (target && target.readyState === WebSocket.OPEN) {
              target.send(JSON.stringify({ type: "webrtc_offer", offer: msg.offer, fromId: clientId }));
            }
          }
        }

        if (msg.type === "webrtc_answer" && subscribedSession && msg.targetId) {
          const viewers = sessionViewers.get(subscribedSession);
          if (viewers) {
            const target = findClientById(viewers, msg.targetId);
            if (target && target.readyState === WebSocket.OPEN) {
              target.send(JSON.stringify({ type: "webrtc_answer", answer: msg.answer, fromId: clientId }));
            }
          }
        }

        if (msg.type === "webrtc_ice" && subscribedSession && msg.targetId) {
          const viewers = sessionViewers.get(subscribedSession);
          if (viewers) {
            const target = findClientById(viewers, msg.targetId);
            if (target && target.readyState === WebSocket.OPEN) {
              target.send(JSON.stringify({ type: "webrtc_ice", candidate: msg.candidate, fromId: clientId }));
            }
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
      wsClientIds.delete(ws);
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

function findClientById(viewers: Set<WebSocket>, id: string): WebSocket | undefined {
  let found: WebSocket | undefined;
  viewers.forEach((ws) => {
    if (wsClientIds.get(ws) === id) found = ws;
  });
  return found;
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
