class JobberRateLimiter {
  private tokens: number;
  private maxTokens: number;
  private refillRate: number;
  private lastRefill: number;
  private requestQueue: Array<{ resolve: () => void; cost: number }> = [];
  private isProcessing = false;

  constructor(maxTokens = 10000, refillRate = 500) {
    this.maxTokens = maxTokens;
    this.tokens = maxTokens;
    this.refillRate = refillRate;
    this.lastRefill = Date.now();
  }

  private refill(): void {
    const now = Date.now();
    const elapsed = (now - this.lastRefill) / 1000;
    this.tokens = Math.min(this.maxTokens, this.tokens + elapsed * this.refillRate);
    this.lastRefill = now;
  }

  getWaitTime(cost: number): number {
    this.refill();
    if (this.tokens >= cost) return 0;
    return Math.ceil(((cost - this.tokens) / this.refillRate) * 1000);
  }

  consume(cost: number): void {
    this.refill();
    this.tokens = Math.max(0, this.tokens - cost);
  }

  reportThrottle(): void {
    this.tokens = 0;
    this.lastRefill = Date.now();
  }

  async waitAndConsume(cost: number): Promise<void> {
    return new Promise((resolve) => {
      this.requestQueue.push({ resolve, cost });
      this.processQueue();
    });
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessing || this.requestQueue.length === 0) return;
    this.isProcessing = true;
    while (this.requestQueue.length > 0) {
      const request = this.requestQueue[0];
      const waitTime = this.getWaitTime(request.cost);
      if (waitTime > 0) {
        await new Promise((r) => setTimeout(r, waitTime));
      }
      this.consume(request.cost);
      this.requestQueue.shift();
      request.resolve();
    }
    this.isProcessing = false;
  }

  updateFromResponse(extensions?: {
    cost?: {
      actualQueryCost?: number;
      throttleStatus?: {
        currentlyAvailable?: number;
        maximumAvailable?: number;
        restoreRate?: number;
      };
    };
  }): void {
    if (!extensions?.cost) return;
    const { throttleStatus } = extensions.cost;
    if (throttleStatus) {
      if (typeof throttleStatus.currentlyAvailable === "number") {
        this.tokens = throttleStatus.currentlyAvailable;
        this.lastRefill = Date.now();
      }
      if (typeof throttleStatus.maximumAvailable === "number")
        this.maxTokens = throttleStatus.maximumAvailable;
      if (typeof throttleStatus.restoreRate === "number")
        this.refillRate = throttleStatus.restoreRate;
    }
  }
}

const jobberRateLimiter = new JobberRateLimiter();

async function makeJobberRequest(
  accessToken: string,
  query: string,
  variables: Record<string, any> = {},
  estimatedCost = 100,
  maxRetries = 5,
  tokenRefreshFn?: () => Promise<string | null>
): Promise<any> {
  let currentToken = accessToken;
  let attempt = 0;
  let throttleCount = 0;
  const maxThrottles = 20;
  let lastError: Error | null = null;
  let tokenRefreshed = false;

  while (attempt < maxRetries) {
    await jobberRateLimiter.waitAndConsume(estimatedCost);
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 60000);
      const response = await fetch("https://api.getjobber.com/api/graphql", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${currentToken}`,
          "Content-Type": "application/json",
          "X-JOBBER-GRAPHQL-VERSION": "2025-01-20",
        },
        body: JSON.stringify({ query, variables }),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (response.status === 429) {
        throttleCount++;
        if (throttleCount >= maxThrottles)
          throw new Error("Max throttle waits exceeded (HTTP 429)");
        jobberRateLimiter.reportThrottle();
        const retryAfter = response.headers.get("Retry-After");
        const waitTime = retryAfter ? parseInt(retryAfter) * 1000 : 60000;
        await new Promise((r) => setTimeout(r, waitTime));
        continue;
      }

      if (response.status === 401 || response.status === 403) {
        if (!tokenRefreshed && tokenRefreshFn) {
          const newToken = await tokenRefreshFn();
          if (newToken) { currentToken = newToken; tokenRefreshed = true; continue; }
        }
        const err = new Error(`Jobber auth failed (HTTP ${response.status})`);
        (err as any).permanent = true;
        throw err;
      }

      if (!response.ok) {
        const errorText = await response.text();
        if (response.status === 503) {
          throttleCount++;
          if (throttleCount >= maxThrottles) throw new Error("Max 503 waits exceeded");
          await new Promise((r) => setTimeout(r, Math.min(30000, 5000 * throttleCount)));
          continue;
        }
        lastError = new Error(`HTTP ${response.status}: ${errorText.slice(0, 200)}`);
        attempt++;
        if (attempt >= maxRetries) break;
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }

      const data = await response.json();

      if (data.extensions) jobberRateLimiter.updateFromResponse(data.extensions);

      if (data.errors?.length > 0) {
        const isThrottled = data.errors.some(
          (e: any) => e.extensions?.code === "THROTTLED" || e.message === "Throttled"
        );
        if (isThrottled) {
          throttleCount++;
          if (throttleCount >= maxThrottles)
            throw new Error("Max throttle waits exceeded (GraphQL)");
          const available = data.extensions?.cost?.throttleStatus?.currentlyAvailable ?? 0;
          const restoreRate = data.extensions?.cost?.throttleStatus?.restoreRate ?? 500;
          const requestedCost = data.extensions?.cost?.requestedQueryCost ?? estimatedCost;
          const pointsNeeded = Math.max(0, requestedCost - available);
          const waitSec = Math.max(5, Math.ceil(pointsNeeded / restoreRate) + 2);
          await new Promise((r) => setTimeout(r, waitSec * 1000));
          continue;
        }
        if (!data.data) {
          throw new Error(`GraphQL error: ${data.errors.map((e: any) => e.message).join("; ")}`);
        }
      }

      return data;
    } catch (err: any) {
      if (err.permanent) throw err;
      lastError = err;
      attempt++;
      if (attempt >= maxRetries) break;
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
  throw lastError || new Error("Max retries exceeded");
}

export { JobberRateLimiter, jobberRateLimiter, makeJobberRequest };
