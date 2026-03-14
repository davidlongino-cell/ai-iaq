import fetch from "node-fetch";
import crypto from "crypto";
import { db } from "./db";
import { sql } from "drizzle-orm";
import { makeJobberRequest } from "./jobber-rate-limiter";

const JOBBER_AUTH_URL = "https://api.getjobber.com/api/oauth/authorize";
const JOBBER_TOKEN_URL = "https://api.getjobber.com/api/oauth/token";

function getRedirectUri(): string {
  if (process.env.REPLIT_DOMAINS) {
    const domain = process.env.REPLIT_DOMAINS.split(",")[0];
    return `https://${domain}/api/jobber/callback`;
  }
  return "https://hvacpro.replit.app/api/jobber/callback";
}

let tokenCache: {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
} | null = null;

let pendingOAuthState: { state: string; expiresAt: number } | null = null;

export function getAuthUrl(): { url: string; state: string } {
  const clientId = process.env.JOBBER_CLIENT_ID?.trim();
  if (!clientId) throw new Error("JOBBER_CLIENT_ID not configured");

  const state = crypto.randomBytes(32).toString("hex");
  pendingOAuthState = { state, expiresAt: Date.now() + 10 * 60 * 1000 };

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getRedirectUri(),
    response_type: "code",
    scope: "read_jobs write_jobs read_clients write_notes",
    state,
  });

  return { url: `${JOBBER_AUTH_URL}?${params.toString()}`, state };
}

export function validateOAuthState(state: string): boolean {
  if (!pendingOAuthState) return false;
  if (Date.now() > pendingOAuthState.expiresAt) {
    pendingOAuthState = null;
    return false;
  }
  const valid = crypto.timingSafeEqual(
    Buffer.from(state),
    Buffer.from(pendingOAuthState.state)
  );
  pendingOAuthState = null;
  return valid;
}

export async function exchangeCode(code: string): Promise<void> {
  const clientId = process.env.JOBBER_CLIENT_ID?.trim();
  const clientSecret = process.env.JOBBER_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new Error("Jobber credentials not configured");

  const resp = await fetch(JOBBER_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "authorization_code",
      code,
      redirect_uri: getRedirectUri(),
    }),
  });

  if (!resp.ok) {
    const text = await resp.text();
    console.error("[jobber] Token exchange failed:", resp.status, text);
    throw new Error("Failed to authorize with Jobber");
  }

  const data = (await resp.json()) as any;
  tokenCache = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  };

  await db.execute(sql`
    INSERT INTO app_settings (key, value)
    VALUES ('jobber_tokens', ${JSON.stringify(tokenCache)})
    ON CONFLICT (key) DO UPDATE SET value = ${JSON.stringify(tokenCache)}
  `);

  console.log("[jobber] Token acquired and saved");
}

async function loadTokenFromDb(): Promise<boolean> {
  try {
    const result = await db.execute(sql`SELECT value FROM app_settings WHERE key = 'jobber_tokens'`);
    const rows = result.rows as any[];
    if (rows.length > 0 && rows[0].value) {
      const parsed = typeof rows[0].value === "string" ? JSON.parse(rows[0].value) : rows[0].value;
      if (parsed.accessToken && parsed.refreshToken) {
        tokenCache = parsed;
        return true;
      }
    }
  } catch {}
  return false;
}

async function refreshAccessToken(): Promise<string | null> {
  if (!tokenCache?.refreshToken) {
    await clearTokens();
    return null;
  }

  const clientId = process.env.JOBBER_CLIENT_ID?.trim();
  const clientSecret = process.env.JOBBER_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  const resp = await fetch(JOBBER_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: tokenCache.refreshToken,
    }),
  });

  if (!resp.ok) {
    console.error("[jobber] Token refresh failed:", resp.status);
    await clearTokens();
    return null;
  }

  const data = (await resp.json()) as any;
  tokenCache = {
    accessToken: data.access_token,
    refreshToken: data.refresh_token || tokenCache!.refreshToken,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  };

  await db.execute(sql`
    INSERT INTO app_settings (key, value)
    VALUES ('jobber_tokens', ${JSON.stringify(tokenCache)})
    ON CONFLICT (key) DO UPDATE SET value = ${JSON.stringify(tokenCache)}
  `);

  console.log("[jobber] Token refreshed");
  return tokenCache.accessToken;
}

async function clearTokens(): Promise<void> {
  tokenCache = null;
  try {
    await db.execute(sql`DELETE FROM app_settings WHERE key = 'jobber_tokens'`);
  } catch {}
}

async function getAccessToken(): Promise<string> {
  if (!tokenCache) {
    const loaded = await loadTokenFromDb();
    if (!loaded) throw new Error("Jobber not connected. Please authorize in Settings.");
  }

  if (Date.now() >= tokenCache!.expiresAt - 60000) {
    const newToken = await refreshAccessToken();
    if (!newToken) throw new Error("Jobber session expired. Please reconnect in Settings.");
    return newToken;
  }

  return tokenCache!.accessToken;
}

async function graphql(query: string, variables?: any, estimatedCost = 50): Promise<any> {
  const token = await getAccessToken();

  const result = await makeJobberRequest(
    token,
    query,
    variables || {},
    estimatedCost,
    5,
    async () => refreshAccessToken()
  );

  return result.data;
}

export async function searchJobs(searchTerm: string): Promise<any[]> {
  const data = await graphql(`
    query SearchJobs($searchTerm: String!) {
      jobs(searchTerm: $searchTerm, first: 10) {
        nodes {
          id
          jobNumber
          title
          client {
            id
            firstName
            lastName
            companyName
          }
          jobStatus
          startAt
        }
      }
    }
  `, { searchTerm }, 50);

  return data.jobs?.nodes || [];
}

export async function getJob(jobNumber: string): Promise<any> {
  const data = await graphql(`
    query GetJob($searchTerm: String!) {
      jobs(searchTerm: $searchTerm, first: 1) {
        nodes {
          id
          jobNumber
          title
          client {
            id
            firstName
            lastName
            companyName
          }
          jobStatus
          startAt
        }
      }
    }
  `, { searchTerm: jobNumber }, 50);

  const nodes = data.jobs?.nodes || [];
  return nodes.length > 0 ? nodes[0] : null;
}

export async function introspectMutations(): Promise<any> {
  const data = await graphql(`
    query {
      __schema {
        mutationType {
          fields {
            name
          }
        }
      }
    }
  `, {}, 1);
  return data.__schema?.mutationType?.fields?.map((f: any) => f.name) || [];
}

export async function introspectMutation(name: string): Promise<any> {
  const data = await graphql(`
    query {
      __type(name: "Mutation") {
        fields {
          name
          args {
            name
            type {
              name
              kind
              ofType { name kind ofType { name kind ofType { name kind } } }
              inputFields { name type { name kind ofType { name kind } } }
            }
          }
          type {
            name
            kind
            fields {
              name
              type { name kind ofType { name kind } }
            }
          }
        }
      }
    }
  `, {}, 1);
  const fields = data.__type?.fields || [];
  return fields.find((f: any) => f.name === name);
}

export async function introspectType(typeName: string): Promise<any> {
  const data = await graphql(`
    query {
      __type(name: "${typeName}") {
        name
        kind
        fields {
          name
          type { name kind ofType { name kind } }
        }
        inputFields {
          name
          type { name kind ofType { name kind ofType { name kind } } }
        }
      }
    }
  `, {}, 1);
  return data.__type;
}

export async function createJobNote(jobId: string, message: string, pdfUrl?: string): Promise<any> {
  console.log(`[jobber] Creating note on job ${jobId}${pdfUrl ? " with PDF" : ""}`);
  const start = Date.now();

  const data = await graphql(`
    mutation CreateJobNote($jobId: EncodedId!, $input: JobCreateNoteInput!) {
      jobCreateNote(jobId: $jobId, input: $input) {
        jobNote {
          id
          message
          createdAt
        }
        userErrors {
          message
          path
        }
      }
    }
  `, { jobId, input: { message } }, 10);

  if (data.jobCreateNote?.userErrors?.length) {
    throw new Error(`Note creation failed: ${data.jobCreateNote.userErrors.map((e: any) => e.message).join(", ")}`);
  }

  const noteId = data.jobCreateNote?.jobNote?.id;
  console.log(`[jobber] Note created in ${Date.now() - start}ms, id=${noteId}`);

  if (pdfUrl && noteId) {
    try {
      console.log(`[jobber] Adding PDF attachment via jobNoteAddAttachment: ${pdfUrl}`);
      const attachData = await graphql(`
        mutation AddNoteAttachment($noteId: EncodedId!, $jobId: EncodedId!, $noteAddAttachmentAttributes: [NoteAttachmentAttributes!]!) {
          jobNoteAddAttachment(noteId: $noteId, jobId: $jobId, noteAddAttachmentAttributes: $noteAddAttachmentAttributes) {
            attachmentsToBeAdded {
              url
            }
            userErrors {
              message
              path
            }
          }
        }
      `, {
        noteId,
        jobId,
        noteAddAttachmentAttributes: [{ url: pdfUrl }]
      }, 10);

      if (attachData.jobNoteAddAttachment?.userErrors?.length) {
        console.log(`[jobber] Attachment userErrors: ${JSON.stringify(attachData.jobNoteAddAttachment.userErrors)}`);
      } else {
        console.log(`[jobber] PDF attached successfully: ${JSON.stringify(attachData.jobNoteAddAttachment?.attachmentsToBeAdded)}`);
      }
    } catch (attachErr: any) {
      console.log(`[jobber] Attachment failed: ${attachErr.message}`);
    }
  }

  return data.jobCreateNote?.jobNote;
}

export function isConfigured(): boolean {
  return !!(process.env.JOBBER_CLIENT_ID && process.env.JOBBER_CLIENT_SECRET);
}

export async function isConnected(): Promise<boolean> {
  try {
    if (tokenCache?.accessToken && tokenCache?.refreshToken) return true;
    return await loadTokenFromDb();
  } catch {
    return false;
  }
}

export async function disconnect(): Promise<void> {
  await clearTokens();
}
