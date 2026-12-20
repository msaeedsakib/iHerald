import { renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db/client";
import { uploads } from "../db/schema";
import { getEnv } from "../env";
import { randomBase62, sha256Hex } from "../lib/crypto";

export const MAX_UPLOAD_BYTES = 314_572_800;
export const UPLOAD_LINK_TTL_MS = 15 * 60 * 1000;

export const UPLOAD_TYPE_EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
} as const;

export type UploadMimeType = keyof typeof UPLOAD_TYPE_EXTENSIONS;
export type UploadExtension = (typeof UPLOAD_TYPE_EXTENSIONS)[UploadMimeType];

export const ACCEPTED_UPLOAD_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/quicktime",
] as const;

const FLUSH_THRESHOLD_BYTES = 1024 * 1024;
const inFlightCounts = new Map<string, number>();

export function isAcceptedUploadType(value: string): value is UploadMimeType {
  return Object.hasOwn(UPLOAD_TYPE_EXTENSIONS, value);
}

export function mediaFilePath(fileName: string): string {
  return join(getEnv().stateDir, fileName);
}

export function publicMediaUrl(fileName: string): string {
  return `${getEnv().publicUrl}/media/${fileName}`;
}

export function isUploadInFlight(mediaId: string): boolean {
  return (inFlightCounts.get(mediaId) ?? 0) > 0;
}

function incrementInFlight(mediaId: string): void {
  inFlightCounts.set(mediaId, (inFlightCounts.get(mediaId) ?? 0) + 1);
}

function decrementInFlight(mediaId: string): void {
  const current = inFlightCounts.get(mediaId) ?? 0;
  if (current <= 1) {
    inFlightCounts.delete(mediaId);
  } else {
    inFlightCounts.set(mediaId, current - 1);
  }
}

function parseMediaType(header: string | null): string | null {
  if (!header) {
    return null;
  }
  const mediaType = header.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  return mediaType.length > 0 ? mediaType : null;
}

function parseContentLength(header: string | null): number | null {
  if (!header) {
    return null;
  }
  const trimmed = header.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  return Number(trimmed);
}

export type UploadPutOptions = {
  now?: () => number;
};

export async function handleUploadPut(
  request: Request,
  token: string,
  options?: UploadPutOptions,
): Promise<Response> {
  const now = options?.now ?? Date.now;
  const startedAtMs = now();

  const row = db
    .select()
    .from(uploads)
    .where(eq(uploads.uploadTokenHash, sha256Hex(token)))
    .get();

  if (!row || row.receivedAt !== null || startedAtMs >= row.linkExpiresAt) {
    return Response.json({ error: "not found" }, { status: 404 });
  }

  const mediaType = parseMediaType(request.headers.get("content-type"));
  if (mediaType !== row.type) {
    return Response.json({ error: "unsupported media type" }, { status: 415 });
  }

  const declaredLength = parseContentLength(request.headers.get("content-length"));
  if (declaredLength !== null && declaredLength > MAX_UPLOAD_BYTES) {
    return Response.json({ error: "payload too large" }, { status: 413 });
  }

  incrementInFlight(row.mediaId);
  const tempPath = mediaFilePath(`${row.mediaId}.${row.extension}.${randomBase62(12)}.part`);
  let writer: Bun.FileSink | null = null;
  let tempCreated = false;
  let committed = false;

  try {
    if (!request.body) {
      return Response.json({ error: "empty body" }, { status: 400 });
    }

    const reader = request.body.getReader();
    let totalBytes = 0;
    let bufferedBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value || value.byteLength === 0) {
        continue;
      }

      totalBytes += value.byteLength;
      if (totalBytes > MAX_UPLOAD_BYTES) {
        await reader.cancel().catch(() => {});
        return Response.json({ error: "payload too large" }, { status: 413 });
      }

      if (!writer) {
        writer = Bun.file(tempPath).writer({ highWaterMark: FLUSH_THRESHOLD_BYTES });
        tempCreated = true;
      }

      const writeResult = writer.write(value);
      if (writeResult instanceof Promise) {
        await writeResult;
      }

      bufferedBytes += value.byteLength;
      if (bufferedBytes >= FLUSH_THRESHOLD_BYTES) {
        await writer.flush();
        bufferedBytes = 0;
      }
    }

    if (totalBytes === 0 || !writer) {
      return Response.json({ error: "empty body" }, { status: 400 });
    }

    await writer.end();
    writer = null;

    const receivedAt = now();
    const updated = db
      .update(uploads)
      .set({ size: totalBytes, receivedAt })
      .where(and(eq(uploads.mediaId, row.mediaId), isNull(uploads.receivedAt)))
      .returning({ mediaId: uploads.mediaId })
      .get();

    if (!updated) {
      return Response.json({ error: "not found" }, { status: 404 });
    }

    const publicFileName = `${row.mediaId}.${row.extension}`;
    renameSync(tempPath, mediaFilePath(publicFileName));
    committed = true;

    return Response.json(
      {
        media_id: row.mediaId,
        url: publicMediaUrl(publicFileName),
      },
      { status: 201 },
    );
  } finally {
    if (writer) {
      try {
        await writer.end();
      } catch {
      }
    }
    if (tempCreated && !committed) {
      rmSync(tempPath, { force: true });
    }
    decrementInFlight(row.mediaId);
  }
}
