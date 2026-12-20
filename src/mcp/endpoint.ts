import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { and, eq, isNull, lte, or } from "drizzle-orm";
import { db } from "../db/client";
import { accessKeys } from "../db/schema";
import { sha256Hex } from "../lib/crypto";
import { registerTools } from "./tools";

const ONE_MINUTE_MS = 60_000;
const SSE_KEEP_ALIVE_MS = 5_000;

export type McpRequestOptions = {
  now?: () => number;
};

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match ? match[1]! : null;
}

function unauthorizedResponse(): Response {
  return Response.json({ error: "invalid access key" }, { status: 401 });
}

export async function handleMcpRequest(
  request: Request,
  options?: McpRequestOptions,
): Promise<Response> {
  const token = extractBearerToken(request);
  if (!token) {
    return unauthorizedResponse();
  }

  const keyHash = sha256Hex(token);
  const keyRow = db
    .select({
      id: accessKeys.id,
      lastUsedAt: accessKeys.lastUsedAt,
    })
    .from(accessKeys)
    .where(eq(accessKeys.keyHash, keyHash))
    .get();

  if (!keyRow) {
    return unauthorizedResponse();
  }

  const nowMs = (options?.now ?? Date.now)();
  if (keyRow.lastUsedAt === null || nowMs - keyRow.lastUsedAt >= ONE_MINUTE_MS) {
    const minuteMs = Math.floor(nowMs / ONE_MINUTE_MS) * ONE_MINUTE_MS;
    db.update(accessKeys)
      .set({ lastUsedAt: minuteMs })
      .where(
        and(
          eq(accessKeys.id, keyRow.id),
          or(isNull(accessKeys.lastUsedAt), lte(accessKeys.lastUsedAt, nowMs - ONE_MINUTE_MS)),
        ),
      )
      .run();
  }

  if (request.method !== "POST") {
    return Response.json(
      {
        jsonrpc: "2.0",
        error: { code: -32000, message: "Method not allowed." },
        id: null,
      },
      { status: 405, headers: { Allow: "POST" } },
    );
  }

  const server = new McpServer({
    name: "iherald",
    version: "0.1.0",
  });
  registerTools(server);

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    keepAliveMs: SSE_KEEP_ALIVE_MS,
  });

  await server.connect(transport);
  return transport.handleRequest(request);
}
