export const GRAPH_API_BASE = "https://graph.facebook.com/v27.0/";
export const TOOL_TIMEOUT_MS = 30_000;
export const DASHBOARD_TIMEOUT_MS = 10_000;

export type GraphMethod = "GET" | "POST" | "DELETE";

export type GraphOptions = {
  method?: GraphMethod;
  params?: Record<string, string | number | boolean | undefined>;
  timeoutMs: number;
};

export class GraphError extends Error {
  readonly kind: "meta" | "unreachable";
  readonly code?: number;
  readonly subcode?: number;

  constructor(
    kind: "meta" | "unreachable",
    message: string,
    details?: { code?: number; subcode?: number },
  ) {
    super(message);
    this.name = "GraphError";
    this.kind = kind;
    this.code = details?.code;
    this.subcode = details?.subcode;
  }
}

type MetaErrorPayload = {
  error?: {
    message?: unknown;
    code?: unknown;
    error_subcode?: unknown;
  };
};

function parseMetaError(payload: unknown): GraphError | null {
  if (typeof payload !== "object" || payload === null || !("error" in payload)) {
    return null;
  }

  const err = (payload as MetaErrorPayload).error;
  if (typeof err !== "object" || err === null) {
    return null;
  }

  const message =
    typeof err.message === "string" && err.message.length > 0 ? err.message : "Meta API error";
  const code = typeof err.code === "number" ? err.code : undefined;
  const subcode = typeof err.error_subcode === "number" ? err.error_subcode : undefined;

  return new GraphError("meta", message, { code, subcode });
}

export async function graphRequest<T>(url: string | URL, init: RequestInit): Promise<T> {
  let response: Response;
  let text: string;

  try {
    response = await fetch(url, init);
    text = await response.text();
  } catch {
    throw new GraphError("unreachable", "Could not reach Meta");
  }

  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new GraphError("unreachable", "Could not reach Meta");
  }

  const metaError = parseMetaError(data);
  if (metaError) {
    throw metaError;
  }

  if (!response.ok) {
    throw new GraphError("unreachable", "Could not reach Meta");
  }

  return data as T;
}

export async function graph<T>(token: string, path: string, options: GraphOptions): Promise<T> {
  const method = options.method ?? "GET";
  const cleanPath = path.replace(/^\/+/, "");
  const url = new URL(cleanPath, GRAPH_API_BASE);
  if (!url.href.startsWith(GRAPH_API_BASE)) {
    throw new Error(`Invalid Graph API path: ${path}`);
  }
  const signal = AbortSignal.timeout(options.timeoutMs);

  const searchParams = new URLSearchParams();
  searchParams.set("access_token", token);

  if (options.params) {
    for (const [key, value] of Object.entries(options.params)) {
      if (value !== undefined) {
        searchParams.set(key, String(value));
      }
    }
  }

  if (method === "POST") {
    return graphRequest<T>(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: searchParams.toString(),
      signal,
    });
  }

  for (const [key, value] of searchParams.entries()) {
    url.searchParams.set(key, value);
  }

  return graphRequest<T>(url, {
    method,
    signal,
  });
}
