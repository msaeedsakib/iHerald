import { navigate } from "./App";

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown) {
    super(`API request failed with status ${status}`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

export type ApiInit = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
};

async function readBody(response: Response): Promise<unknown> {
  if (response.status === 204) {
    return undefined;
  }

  const text = await response.text();
  if (!text) {
    return null;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
}

export async function api<T>(path: string, init?: ApiInit): Promise<T> {
  const method = init?.method ?? "GET";
  const headers = new Headers();
  let body: string | undefined;

  if (method !== "GET") {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(init?.body ?? {});
  }

  const response = await fetch(path, {
    method,
    headers,
    body,
    credentials: "same-origin",
  });

  const parsed = await readBody(response);

  if (response.status === 401) {
    navigate("/sign-in");
    throw new ApiError(401, parsed);
  }

  if (!response.ok) {
    throw new ApiError(response.status, parsed);
  }

  return parsed as T;
}
