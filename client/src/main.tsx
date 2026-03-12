import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";

const isNative = typeof window !== "undefined" && !window.location.hostname.includes("replit");
const API_BASE = isNative ? "https://hvacpro.replit.app" : "";
const splashStart = Date.now();
const MIN_SPLASH_MS = 2500;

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
      setTimeout(() => splash.remove(), 500);
    }
  }, remaining);
}

async function checkServerReady(maxRetries = 5): Promise<boolean> {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      updateSplashStatus(`Connecting to server... (${attempt + 1}/${maxRetries})`);
      const res = await fetch(`${API_BASE}/api/health`, { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        if (data.ok) return true;
      }
    } catch {}
    const delay = Math.min(1000 * Math.pow(2, attempt), 10000);
    await new Promise(r => setTimeout(r, delay));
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
    updateSplashStatus("Waiting for server to start...");
    console.warn("[HVAC Pro] Detected Replit holding page — waiting for server...");
    const ready = await checkServerReady(8);
    if (ready) {
      window.location.reload();
      return;
    }
  }

  if (isNative) {
    updateSplashStatus("Connecting to server...");
    const ready = await checkServerReady(3);
    if (!ready) {
      console.warn("[HVAC Pro] Server not reachable, proceeding with cached data...");
    }
  }

  updateSplashStatus("Loading application...");
  createRoot(document.getElementById("root")!).render(<App />);
  dismissSplash();
}

boot();
