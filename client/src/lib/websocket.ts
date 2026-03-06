type MessageHandler = (data: any) => void;

let ws: WebSocket | null = null;
let currentSessionId: string | null = null;
let currentRole: string | null = null;
const handlers = new Set<MessageHandler>();
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

function getWsUrl() {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws`;
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  ws = new WebSocket(getWsUrl());

  ws.onopen = () => {
    if (currentSessionId) {
      ws?.send(JSON.stringify({ type: "subscribe", sessionId: currentSessionId, role: currentRole }));
    }
  };

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      handlers.forEach((h) => h(data));
    } catch {}
  };

  ws.onclose = () => {
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, 3000);
  };

  ws.onerror = () => {
    ws?.close();
  };
}

export function subscribeToSession(sessionId: string, role?: string) {
  currentSessionId = sessionId;
  currentRole = role || "viewer";
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    connect();
  } else {
    ws.send(JSON.stringify({ type: "subscribe", sessionId, role: currentRole }));
  }
}

export function sendWsMessage(data: any) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

export function onSessionMessage(handler: MessageHandler) {
  handlers.add(handler);
  if (!ws) connect();
  return () => {
    handlers.delete(handler);
  };
}

export function disconnectWs() {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  currentSessionId = null;
  currentRole = null;
  handlers.clear();
  ws?.close();
  ws = null;
}
