import { mkdirSync } from "node:fs";

export class EnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnvError";
  }
}

export type Env = {
  publicUrl: string;
  publicHost: string;
  tokenKey: Uint8Array;
  stateDir: string;
  port: number;
  host: string;
};

export type CliEnv = Pick<Env, "publicUrl" | "stateDir">;

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

function parsePublicUrl(source: Record<string, string | undefined>): {
  publicUrl: string;
  publicHost: string;
} {
  const raw = source.PUBLIC_URL?.trim();
  if (!raw) {
    throw new EnvError("PUBLIC_URL is required");
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new EnvError("PUBLIC_URL must be an absolute http or https URL");
  }

  if ((parsed.protocol !== "http:" && parsed.protocol !== "https:") || !parsed.hostname) {
    throw new EnvError("PUBLIC_URL must be an absolute http or https URL");
  }

  return {
    publicUrl: raw.replace(/\/+$/, ""),
    publicHost: parsed.hostname,
  };
}

export function getStateDir(source: Record<string, string | undefined> = process.env): string {
  const stateDir = source.STATE_DIR?.trim();
  if (!stateDir) {
    throw new EnvError("STATE_DIR is required");
  }

  try {
    mkdirSync(stateDir, { recursive: true });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new EnvError(`STATE_DIR could not be created: ${reason}`);
  }

  return stateDir;
}

function parseTokenKey(source: Record<string, string | undefined>): Uint8Array {
  const raw = source.TOKEN_KEY?.trim();
  if (!raw) {
    throw new EnvError("TOKEN_KEY is required");
  }

  if (!BASE64_PATTERN.test(raw)) {
    throw new EnvError("TOKEN_KEY must be valid base64 decoding to 32 bytes");
  }

  const decoded = Buffer.from(raw, "base64");
  const normalizedInput = raw.replace(/=+$/, "");
  const normalizedDecoded = decoded.toString("base64").replace(/=+$/, "");

  if (decoded.byteLength !== 32 || normalizedInput !== normalizedDecoded) {
    throw new EnvError("TOKEN_KEY must be base64 decoding to exactly 32 bytes");
  }

  return Uint8Array.from(decoded);
}

function parsePort(source: Record<string, string | undefined>): number {
  const raw = source.PORT?.trim();
  if (!raw) {
    throw new EnvError("PORT is required");
  }

  if (!/^\d+$/.test(raw)) {
    throw new EnvError("PORT must be a whole number");
  }

  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new EnvError("PORT must be a whole number between 1 and 65535");
  }

  return port;
}

function parseHost(source: Record<string, string | undefined>): string {
  const raw = source.HOST?.trim();
  return raw || "127.0.0.1";
}

export function parseCliEnv(source: Record<string, string | undefined>): CliEnv {
  const { publicUrl } = parsePublicUrl(source);
  const stateDir = getStateDir(source);
  return { publicUrl, stateDir };
}

export function parseEnv(source: Record<string, string | undefined>): Env {
  const { publicUrl, publicHost } = parsePublicUrl(source);
  const tokenKey = parseTokenKey(source);
  const stateDir = getStateDir(source);
  const port = parsePort(source);
  const host = parseHost(source);
  return { publicUrl, publicHost, tokenKey, stateDir, port, host };
}

let cachedEnv: Env | null = null;
let cachedCliEnv: CliEnv | null = null;

export function getEnv(): Env {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function getCliEnv(): CliEnv {
  if (!cachedCliEnv) {
    cachedCliEnv = parseCliEnv(process.env);
  }
  return cachedCliEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
  cachedCliEnv = null;
}
