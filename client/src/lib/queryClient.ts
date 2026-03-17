import { QueryClient, QueryFunction } from "@tanstack/react-query";
import { Capacitor } from "@capacitor/core";
import { cacheSet, cacheGet, isCacheableUrl, queueAdd, getQueueDescription } from "./offline-store";
import { getOnlineStatus } from "@/hooks/use-online-status";

const isNative = Capacitor.isNativePlatform();
const currentOrigin = typeof window !== "undefined" ? window.location.origin : "";
const TARGET_ORIGIN = "https://hvacpro.replit.app";
const alreadyOnServer = currentOrigin === TARGET_ORIGIN || currentOrigin.includes("hvacpro");
const API_BASE = isNative && !alreadyOnServer ? TARGET_ORIGIN : "";

export function resolveUrl(url: string): string {
  if (url.startsWith("http")) return url;
  return `${API_BASE}${url}`;
}

async function throwIfResNotOk(res: Response) {
  if (!res.ok) {
    const text = (await res.text()) || res.statusText;
    throw new Error(`${res.status}: ${text}`);
  }
}

export async function apiRequest(
  method: string,
  url: string,
  data?: unknown | undefined,
): Promise<Response> {
  try {
    const res = await fetch(resolveUrl(url), {
      method,
      headers: data ? { "Content-Type": "application/json" } : {},
      body: data ? JSON.stringify(data) : undefined,
      credentials: "include",
    });

    await throwIfResNotOk(res);
    return res;
  } catch (err) {
    if (getOnlineStatus() === "offline" || !navigator.onLine) {
      const desc = getQueueDescription(method, url);
      if (desc && method !== "GET") {
        await queueAdd({
          method,
          url,
          body: data,
          createdAt: Date.now(),
          description: desc,
        });
        return new Response(JSON.stringify({ queued: true, offline: true }), {
          status: 202,
          headers: { "Content-Type": "application/json" },
        });
      }
    }
    throw err;
  }
}

type UnauthorizedBehavior = "returnNull" | "throw";
export const getQueryFn: <T>(options: {
  on401: UnauthorizedBehavior;
}) => QueryFunction<T> =
  ({ on401: unauthorizedBehavior }) =>
  async ({ queryKey }) => {
    const url = resolveUrl(queryKey.join("/") as string);

    try {
      const res = await fetch(url, { credentials: "include" });

      if (unauthorizedBehavior === "returnNull" && res.status === 401) {
        return null;
      }

      await throwIfResNotOk(res);
      const data = await res.json();

      if (isCacheableUrl(url)) {
        cacheSet(url, data).catch(() => {});
      }

      return data;
    } catch (err) {
      if (getOnlineStatus() === "offline" || !navigator.onLine) {
        if (isCacheableUrl(url)) {
          const cached = await cacheGet(url);
          if (cached) {
            console.log(`[offline] Serving cached: ${url} (${Math.round((Date.now() - cached.timestamp) / 1000)}s old)`);
            return cached.data as T;
          }
        }
      }
      throw err;
    }
  };

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      queryFn: getQueryFn({ on401: "throw" }),
      refetchInterval: false,
      refetchOnWindowFocus: true,
      staleTime: isNative ? 30000 : 60000,
      retry: isNative ? 3 : false,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 10000),
    },
    mutations: {
      retry: isNative ? 2 : false,
      retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 5000),
    },
  },
});
