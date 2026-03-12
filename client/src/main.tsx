import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

const isNative = typeof window !== "undefined" && (
  window.location.protocol === "capacitor:" ||
  (window as any).Capacitor?.isNativePlatform?.() === true ||
  (!window.location.hostname.includes("replit") &&
   !window.location.hostname.includes("127.0.0.1") &&
   window.location.port === "")
);

const API_BASE = isNative ? "https://hvacpro.replit.app" : "";
const splashStart = Date.now();
const MIN_SPLASH_MS = 800;

(window as any).__API_BASE = API_BASE;
(window as any).__IS_NATIVE = isNative;

function updateSplashStatus(text: string) {
  const el = document.querySelector("#splash-screen .splash-status");
  if (el) el.textContent = text;
}

function dismissSplash() {
  const elapsed = Date.now() - splashStart;
  const remaining = Math.max(0, MIN_SPLASH_MS - elapsed);
  setTimeout(() => {
    const splash = document.getElementById("splash-screen");
    if (splash) {
      splash.classList.add("fade-out");
      setTimeout(() => splash.remove(), 400);
    }
  }, remaining);
}

async function checkServerReady(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(`${API_BASE}/api/health`, { cache: "no-store", signal: controller.signal });
    clearTimeout(timeout);
    if (res.ok) {
      const data = await res.json();
      return !!data.ok;
    }
  } catch {}
  return false;
}

function detectHoldingPage(): boolean {
  const html = document.documentElement.innerHTML;
  return html.includes("currently not running") ||
    html.includes("Deploy this app") ||
    html.includes("Learn how to Deploy on Replit") ||
    !document.getElementById("root");
}

async function boot() {
  if (isNative && detectHoldingPage()) {
    updateSplashStatus("Waiting for server...");
    for (let i = 0; i < 4; i++) {
      const ready = await checkServerReady();
      if (ready) {
        window.location.reload();
        return;
      }
      await new Promise(r => setTimeout(r, 1000));
    }
    updateSplashStatus("Server unavailable — loading cached data...");
  }

  if (isNative) {
    updateSplashStatus("Connecting...");
    const ready = await checkServerReady();
    if (!ready) {
      console.warn("[AI IAQ] Server not reachable, proceeding offline...");
      updateSplashStatus("Offline mode");
    }
  }

  updateSplashStatus("Loading app...");
  createRoot(document.getElementById("root")!).render(<App />);
  dismissSplash();
}

boot();
