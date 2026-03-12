import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

const isNative = typeof window !== "undefined" && !window.location.hostname.includes("replit");
const API_BASE = isNative ? "https://hvacpro.replit.app" : "";
const splashStart = Date.now();
const MIN_SPLASH_MS = 2000;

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

async function checkServerReady(maxRetries = 3): Promise<boolean> {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const res = await fetch(`${API_BASE}/api/health`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data.ok) return true;
      }
    } catch {}
    await new Promise(r => setTimeout(r, 1500));
  }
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
    updateSplashStatus("Starting server...");
    const ready = await checkServerReady(6);
    if (ready) {
      window.location.reload();
      return;
    }
  }

  if (isNative) {
    const ready = await checkServerReady(2);
    if (!ready) {
      console.warn("[AI IAQ] Server not reachable, proceeding with cached data...");
    }
  }

  createRoot(document.getElementById("root")!).render(<App />);
  dismissSplash();
}

boot();
