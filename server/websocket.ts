import { WebSocketServer, WebSocket } from "ws";
import type { Server } from "http";
import crypto from "crypto";

interface ClientInfo {
  ws: WebSocket;
  sessionId: string;
  role: "viewer" | "broadcaster";
  clientId: string;
}

const sessionViewers = new Map<string, Set<ClientInfo>>();
const clientMap = new Map<string, ClientInfo>();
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

  console.log(`[WS] WebSocket server started on path /ws, ${authorizedSessions.size} sessions pre-authorized`);

  wss.on("connection", (ws, req) => {
    const origin = req.headers.origin || req.headers.host || "unknown";
    console.log(`[WS] New connection from ${origin}`);
    let clientInfo: ClientInfo | null = null;

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        if (msg.type === "subscribe" && msg.sessionId) {
          console.log(`[WS] Subscribe request: session=${msg.sessionId}, role=${msg.role}, authorized=${authorizedSessions.has(msg.sessionId)}`);
          if (!authorizedSessions.has(msg.sessionId)) {
            ws.send(JSON.stringify({ type: "error", message: "Session not found or not authorized" }));
            return;
          }

          if (clientInfo) {
            removeClient(clientInfo);
          }

          const clientId = crypto.randomUUID();
          const role = msg.role === "broadcaster" ? "broadcaster" : "viewer";
          clientInfo = { ws, sessionId: msg.sessionId, role, clientId };

          if (!sessionViewers.has(msg.sessionId)) {
            sessionViewers.set(msg.sessionId, new Set());
          }
          sessionViewers.get(msg.sessionId)!.add(clientInfo);
          clientMap.set(clientId, clientInfo);

          ws.send(JSON.stringify({ type: "subscribed", clientId }));

          broadcastViewerCount(msg.sessionId);

          if (role === "broadcaster") {
            broadcastToSession(msg.sessionId, { type: "camera_available", available: true }, ws);
            const viewers = sessionViewers.get(msg.sessionId);
            if (viewers) {
              Array.from(viewers).forEach(v => {
                if (v !== clientInfo && v.role === "viewer") {
                  ws.send(JSON.stringify({ type: "viewer_joined", viewerId: v.clientId }));
                }
              });
            }
          }

          if (role === "viewer") {
            const broadcaster = findBroadcaster(msg.sessionId);
            if (broadcaster) {
              ws.send(JSON.stringify({ type: "camera_available", available: true }));
              broadcaster.ws.send(JSON.stringify({ type: "viewer_joined", viewerId: clientId }));
            }
          }
        }

        if (msg.type === "webrtc_offer" && clientInfo && msg.targetId) {
          const target = clientMap.get(msg.targetId);
          if (target && target.ws.readyState === WebSocket.OPEN) {
            target.ws.send(JSON.stringify({ type: "webrtc_offer", offer: msg.offer, fromId: clientInfo.clientId }));
          }
        }

        if (msg.type === "webrtc_answer" && clientInfo && msg.targetId) {
          const target = clientMap.get(msg.targetId);
          if (target && target.ws.readyState === WebSocket.OPEN) {
            target.ws.send(JSON.stringify({ type: "webrtc_answer", answer: msg.answer, fromId: clientInfo.clientId }));
          }
        }

        if (msg.type === "webrtc_viewer_offer" && clientInfo && msg.targetId) {
          const target = clientMap.get(msg.targetId);
          if (target && target.ws.readyState === WebSocket.OPEN) {
            target.ws.send(JSON.stringify({ type: "webrtc_viewer_offer", offer: msg.offer, fromId: clientInfo.clientId }));
          }
        }

        if (msg.type === "webrtc_viewer_answer" && clientInfo && msg.targetId) {
          const target = clientMap.get(msg.targetId);
          if (target && target.ws.readyState === WebSocket.OPEN) {
            target.ws.send(JSON.stringify({ type: "webrtc_viewer_answer", answer: msg.answer, fromId: clientInfo.clientId }));
          }
        }

        if (msg.type === "webrtc_ice" && clientInfo && msg.targetId) {
          const target = clientMap.get(msg.targetId);
          if (target && target.ws.readyState === WebSocket.OPEN) {
            target.ws.send(JSON.stringify({ type: "webrtc_ice", candidate: msg.candidate, fromId: clientInfo.clientId }));
          }
        }

        if (msg.type === "upgrade_to_broadcaster" && clientInfo) {
          clientInfo.role = "broadcaster";
          broadcastToSession(clientInfo.sessionId, { type: "camera_available", available: true }, ws);
          const viewers = sessionViewers.get(clientInfo.sessionId);
          if (viewers) {
            Array.from(viewers).forEach(v => {
              if (v !== clientInfo && v.role === "viewer") {
                ws.send(JSON.stringify({ type: "viewer_joined", viewerId: v.clientId }));
              }
            });
          }
        }

        if (msg.type === "camera_stopped" && clientInfo) {
          clientInfo.role = "viewer";
          broadcastToSession(clientInfo.sessionId, { type: "camera_available", available: false });
        }

        if (msg.type === "testo_live_update" && clientInfo) {
          const viewers = sessionViewers.get(clientInfo.sessionId);
          const viewerCount = viewers ? viewers.size - 1 : 0;
          console.log(`[WS] testo_live_update from ${clientInfo.clientId} → session ${clientInfo.sessionId} (${viewerCount} other clients)`);
          broadcastToSession(clientInfo.sessionId, {
            type: "testo_live_update",
            data: msg.data,
          }, ws);
        }
      } catch {}
    });

    ws.on("close", () => {
      if (clientInfo) {
        const wasBroadcaster = clientInfo.role === "broadcaster";
        const sessionId = clientInfo.sessionId;
        removeClient(clientInfo);

        if (wasBroadcaster) {
          broadcastToSession(sessionId, { type: "camera_available", available: false });
        }
      }
    });
  });
}

function removeClient(info: ClientInfo) {
  clientMap.delete(info.clientId);
  const viewers = sessionViewers.get(info.sessionId);
  if (viewers) {
    viewers.delete(info);
    if (viewers.size === 0) {
      sessionViewers.delete(info.sessionId);
    } else {
      broadcastViewerCount(info.sessionId);
    }
  }
}

function findBroadcaster(sessionId: string): ClientInfo | undefined {
  const viewers = sessionViewers.get(sessionId);
  if (!viewers) return undefined;
  const arr = Array.from(viewers);
  for (let i = 0; i < arr.length; i++) {
    if (arr[i].role === "broadcaster") return arr[i];
  }
  return undefined;
}

function broadcastViewerCount(sessionId: string) {
  const count = sessionViewers.get(sessionId)?.size ?? 0;
  broadcastToSession(sessionId, { type: "viewers", count });
}

export function broadcastToSession(sessionId: string, data: any, excludeWs?: WebSocket) {
  const viewers = sessionViewers.get(sessionId);
  if (!viewers) return;
  const payload = JSON.stringify(data);
  viewers.forEach((v) => {
    if (v.ws.readyState === WebSocket.OPEN && v.ws !== excludeWs) {
      v.ws.send(payload);
    }
  });
}

export function getViewerCount(sessionId: string): number {
  return sessionViewers.get(sessionId)?.size ?? 0;
}

export function broadcastPredictiveAlert(alert: {
  deviceId: string;
  customerId?: string | null;
  severity: string;
  category: string;
  alertName: string;
  title: string;
  message: string;
}): void {
  if (!wss) return;
  const data = {
    type: "predictive_alert",
    alert,
    timestamp: Date.now(),
  };
  sessionViewers.forEach((viewers, sessionId) => {
    if (authorizedSessions.has(sessionId)) {
      broadcastToSession(sessionId, data);
    }
  });
}
