type MessageHandler = (data: any) => void;

let ws: WebSocket | null = null;
let currentSessionId: string | null = null;
let currentRole: string | null = null;
const handlers = new Set<MessageHandler>();
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

const isNative = typeof window !== "undefined" && (
  window.location.protocol === "capacitor:" ||
  (window as any).Capacitor?.isNativePlatform?.() === true ||
  (!window.location.hostname.includes("replit") &&
   !window.location.hostname.includes("127.0.0.1") &&
   window.location.port === "")
);

function getWsUrl() {
  if (isNative) {
    return "wss://hvacpro.replit.app/ws";
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws`;
}

function connect() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }

  const url = getWsUrl();
  console.log(`[WS] Connecting to ${url}`);
  ws = new WebSocket(url);

  ws.onopen = () => {
    console.log(`[WS] Connected`);
    if (currentSessionId) {
      console.log(`[WS] Subscribing to session ${currentSessionId} as ${currentRole}`);
      ws?.send(JSON.stringify({ type: "subscribe", sessionId: currentSessionId, role: currentRole }));
    }
  };

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (data.type === "subscribed") {
        console.log(`[WS] Subscribed OK, clientId=${data.clientId}`);
      } else if (data.type === "error") {
        console.error(`[WS] Server error: ${data.message}`);
      } else if (data.type === "testo_live_update") {
        console.log(`[WS] Received testo_live_update with ${Object.keys(data.data || {}).length} fields`);
      }
      handlers.forEach((h) => h(data));
    } catch {}
  };

  ws.onclose = (e) => {
    console.log(`[WS] Closed (code=${e.code}, reason=${e.reason})`);
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, 3000);
  };

  ws.onerror = (e) => {
    console.error(`[WS] Error`, e);
    ws?.close();
  };
}

export function subscribeToSession(sessionId: string, role?: string) {
  currentSessionId = sessionId;
  currentRole = role || "viewer";
  if (!ws || ws.readyState !== WebSocket.OPEN) {
    connect();
  } else {
    console.log(`[WS] Subscribing to session ${sessionId} as ${currentRole}`);
    ws.send(JSON.stringify({ type: "subscribe", sessionId, role: currentRole }));
  }
}

export function sendWsMessage(data: any) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  } else {
    console.warn(`[WS] Cannot send message, ws not open (readyState=${ws?.readyState})`);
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
