import { statSync } from "node:fs";
import { eq } from "drizzle-orm";
import { db } from "../db/client";
import { uploads } from "../db/schema";
import { mediaFilePath } from "./uploads";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MEDIA_FILE_PATTERN = /^([A-Za-z0-9]+)\.([a-z0-9]+)$/;

type ByteRangeResult =
  | { kind: "none" }
  | { kind: "valid"; start: number; end: number }
  | { kind: "unsatisfiable" };

function parseByteRange(header: string | null, fileSize: number): ByteRangeResult {
  if (!header) {
    return { kind: "none" };
  }

  const match = /^bytes=([^\s,]+)$/i.exec(header.trim());
  if (!match) {
    return { kind: "none" };
  }

  const spec = match[1]!;
  const dashIndex = spec.indexOf("-");
  if (dashIndex === -1) {
    return { kind: "none" };
  }

  const startStr = spec.slice(0, dashIndex);
  const endStr = spec.slice(dashIndex + 1);
  if (startStr === "" && endStr === "") {
    return { kind: "none" };
  }

  if (startStr === "") {
    if (!/^\d+$/.test(endStr)) {
      return { kind: "none" };
    }
    const suffixLength = Number(endStr);
    if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0 || fileSize === 0) {
      return { kind: "unsatisfiable" };
    }
    const start = Math.max(0, fileSize - suffixLength);
    return { kind: "valid", start, end: fileSize - 1 };
  }

  if (!/^\d+$/.test(startStr)) {
    return { kind: "none" };
  }
  const start = Number(startStr);
  if (!Number.isSafeInteger(start)) {
    return { kind: "unsatisfiable" };
  }

  if (endStr === "") {
    if (start >= fileSize) {
      return { kind: "unsatisfiable" };
    }
    return { kind: "valid", start, end: fileSize - 1 };
  }

  if (!/^\d+$/.test(endStr)) {
    return { kind: "none" };
  }
  const end = Number(endStr);
  if (!Number.isSafeInteger(end) || start > end || start >= fileSize) {
    return { kind: "unsatisfiable" };
  }

  return { kind: "valid", start, end: Math.min(end, fileSize - 1) };
}

function notFound(isHead: boolean): Response {
  return new Response(isHead ? null : "Not Found", { status: 404 });
}

export type MediaServeOptions = {
  now?: () => number;
};

export function handleMediaGet(
  request: Request,
  file: string,
  options?: MediaServeOptions,
): Response {
  const isHead = request.method === "HEAD";
  if (request.method !== "GET" && !isHead) {
    return new Response("Method Not Allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD" },
    });
  }

  const match = MEDIA_FILE_PATTERN.exec(file);
  if (!match) {
    return notFound(isHead);
  }

  const mediaId = match[1]!;
  const extension = match[2]!;
  const nowMs = (options?.now ?? Date.now)();

  const row = db
    .select()
    .from(uploads)
    .where(eq(uploads.mediaId, mediaId))
    .get();

  if (!row || row.receivedAt === null || nowMs - row.receivedAt >= SEVEN_DAYS_MS) {
    return notFound(isHead);
  }

  let contentType: string;
  let diskFileName: string;

  if (extension === row.extension) {
    contentType = row.type;
    diskFileName = `${row.mediaId}.${row.extension}`;
  } else if (extension === "jpg" && row.hasJpegCopy) {
    contentType = "image/jpeg";
    diskFileName = `${row.mediaId}.jpg`;
  } else {
    return notFound(isHead);
  }

  const filePath = mediaFilePath(diskFileName);
  let fileSize: number;
  try {
    const stat = statSync(filePath);
    if (!stat.isFile()) {
      return notFound(isHead);
    }
    fileSize = stat.size;
  } catch {
    return notFound(isHead);
  }

  const range = parseByteRange(request.headers.get("range"), fileSize);
  if (range.kind === "unsatisfiable") {
    return new Response(null, {
      status: 416,
      headers: {
        "Content-Type": contentType,
        "X-Content-Type-Options": "nosniff",
        "Accept-Ranges": "bytes",
        "Content-Range": `bytes */${fileSize}`,
        "Content-Length": "0",
      },
    });
  }

  if (range.kind === "valid") {
    const chunkLength = range.end - range.start + 1;
    const headers = {
      "Content-Type": contentType,
      "X-Content-Type-Options": "nosniff",
      "Accept-Ranges": "bytes",
      "Content-Range": `bytes ${range.start}-${range.end}/${fileSize}`,
      "Content-Length": String(chunkLength),
    };
    return new Response(isHead ? null : Bun.file(filePath).slice(range.start, range.end + 1), {
      status: 206,
      headers,
    });
  }

  const headers = {
    "Content-Type": contentType,
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
    "Content-Length": String(fileSize),
  };
  return new Response(isHead ? null : Bun.file(filePath), {
    status: 200,
    headers,
  });
}
