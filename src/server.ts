import { statSync } from "node:fs";
import { resolve, sep } from "node:path";
import {
  handleCreateBusiness,
  handleDeleteBusiness,
  handleListBusinesses,
  handleRenameBusiness,
  handleReplaceBusinessToken,
} from "./api/businesses";
import { handleCreateKey, handleDeleteKey, handleListKeys } from "./api/keys";
import { handleGetSession, handleSignOut } from "./api/session";
import { withApi } from "./auth/guard";
import {
  handleRegisterOptions,
  handleRegisterStatus,
  handleRegisterVerify,
} from "./auth/register";
import { handleSignInOptions, handleSignInVerify } from "./auth/signin";
import { startCleanup } from "./cleanup";
import { EnvError, getEnv } from "./env";
import { handleMcpRequest } from "./mcp/endpoint";
import { handleMediaGet } from "./media/serve";
import { handleUploadPut } from "./media/uploads";

const webDistDir = resolve(import.meta.dir, "../web/dist");
const indexHtmlPath = resolve(webDistDir, "index.html");

function isPrefixMatch(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function serveStaticOrSpa(pathname: string): Response {
  let decodedPath: string;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  const relativePath = decodedPath.replace(/^\/+/, "");
  if (relativePath) {
    const candidate = resolve(webDistDir, relativePath);
    if (candidate.startsWith(`${webDistDir}${sep}`)) {
      try {
        if (statSync(candidate).isFile()) {
          return new Response(Bun.file(candidate));
        }
      } catch {
      }
    }
  }

  try {
    if (statSync(indexHtmlPath).isFile()) {
      return new Response(Bun.file(indexHtmlPath), {
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    }
  } catch {
  }

  return new Response("Dashboard build not found", { status: 404 });
}

let env: ReturnType<typeof getEnv>;
try {
  env = getEnv();
} catch (error) {
  if (error instanceof EnvError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}

startCleanup();

const apiNotFound = withApi(() => Response.json({ error: "not found" }, { status: 404 }));

const server = Bun.serve({
  hostname: env.host,
  port: env.port,
  maxRequestBodySize: 512 * 1024 * 1024,
  routes: {
    "/healthz": () => new Response("ok"),
    "/auth/signin/options": { POST: handleSignInOptions },
    "/auth/signin/verify": { POST: handleSignInVerify },
    "/auth/register/options": { POST: (request) => handleRegisterOptions(request) },
    "/auth/register/verify": { POST: (request) => handleRegisterVerify(request) },
    "/auth/register/:token": { GET: (request) => handleRegisterStatus(request.params.token) },
    "/api/session": withApi((request) =>
      request.method === "GET"
        ? handleGetSession()
        : Response.json({ error: "method not allowed" }, { status: 405 }),
    ),
    "/api/session/sign-out": withApi((request) =>
      request.method === "POST"
        ? handleSignOut(request)
        : Response.json({ error: "method not allowed" }, { status: 405 }),
    ),
    "/api/businesses": withApi((request) => {
      if (request.method === "GET") {
        return handleListBusinesses();
      }
      if (request.method === "POST") {
        return handleCreateBusiness(request);
      }
      return Response.json({ error: "method not allowed" }, { status: 405 });
    }),
    "/api/businesses/:id": (request) =>
      withApi((req) => {
        if (req.method === "PATCH") {
          return handleRenameBusiness(req, request.params.id);
        }
        if (req.method === "DELETE") {
          return handleDeleteBusiness(request.params.id);
        }
        return Response.json({ error: "method not allowed" }, { status: 405 });
      })(request),
    "/api/businesses/:id/token": (request) =>
      withApi((req) =>
        req.method === "PUT"
          ? handleReplaceBusinessToken(req, request.params.id)
          : Response.json({ error: "method not allowed" }, { status: 405 }),
      )(request),
    "/api/keys": withApi((request) => {
      if (request.method === "GET") {
        return handleListKeys();
      }
      if (request.method === "POST") {
        return handleCreateKey(request);
      }
      return Response.json({ error: "method not allowed" }, { status: 405 });
    }),
    "/api/keys/:id": (request) =>
      withApi((req) =>
        req.method === "DELETE"
          ? handleDeleteKey(request.params.id)
          : Response.json({ error: "method not allowed" }, { status: 405 }),
      )(request),
    "/mcp": (request) => handleMcpRequest(request),
    "/upload/:token": { PUT: (request) => handleUploadPut(request, request.params.token) },
    "/media/:file": {
      GET: (request) => handleMediaGet(request, request.params.file),
      HEAD: (request) => handleMediaGet(request, request.params.file),
    },
  },
  fetch(request) {
    const { pathname } = new URL(request.url);

    if (isPrefixMatch(pathname, "/api")) {
      return apiNotFound(request);
    }

    if (
      isPrefixMatch(pathname, "/auth") ||
      isPrefixMatch(pathname, "/mcp") ||
      isPrefixMatch(pathname, "/upload") ||
      isPrefixMatch(pathname, "/media")
    ) {
      return new Response("Not Found", { status: 404 });
    }

    if (request.method === "GET" || request.method === "HEAD") {
      return serveStaticOrSpa(pathname);
    }

    return new Response("Not Found", { status: 404 });
  },
});

function shutdown(): void {
  server.stop();
  process.exit(0);
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

console.log(`iHerald listening on http://${server.hostname}:${server.port}`);
