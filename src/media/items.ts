import { renameSync, rmSync } from "node:fs";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { db } from "../db/client";
import { uploads } from "../db/schema";
import { getEnv } from "../env";
import { randomBase62 } from "../lib/crypto";
import { ToolError } from "../mcp/result";
import { isUploadInFlight, mediaFilePath, publicMediaUrl } from "./uploads";

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const MEDIA_FILE_PATTERN = /^([A-Za-z0-9]+)\.([a-z0-9]+)$/;

export type ResolvedMedia = {
  url: string;
  kind: "image" | "video" | "unknown";
  source: "upload" | "outside";
};

export type ResolveMediaOptions = {
  now?: () => number;
};

function parseOwnMediaUrl(
  item: string,
  publicUrl: string,
): { isOwnMedia: false } | { isOwnMedia: true; mediaId: string | null } {
  const exactPrefix = `${publicUrl}/media/`;
  if (item.startsWith(exactPrefix)) {
    const rest = item.slice(exactPrefix.length);
    const match = MEDIA_FILE_PATTERN.exec(rest);
    return { isOwnMedia: true, mediaId: match ? match[1]! : null };
  }

  try {
    const parsedPublic = new URL(publicUrl);
    const parsedItem = new URL(item);
    const basePath = parsedPublic.pathname.replace(/\/+$/, "");
    const mediaPathPrefix = `${basePath}/media/`;
    if (parsedItem.origin === parsedPublic.origin && parsedItem.pathname.startsWith(mediaPathPrefix)) {
      if (parsedItem.search || parsedItem.hash) {
        return { isOwnMedia: true, mediaId: null };
      }
      const rest = parsedItem.pathname.slice(mediaPathPrefix.length);
      const match = MEDIA_FILE_PATTERN.exec(rest);
      return { isOwnMedia: true, mediaId: match ? match[1]! : null };
    }
  } catch {
  }

  return { isOwnMedia: false };
}

function needsJpegCopy(type: string, platform: "facebook" | "instagram"): boolean {
  if (platform === "instagram") {
    return type === "image/png" || type === "image/webp";
  }
  return type === "image/webp";
}

async function ensureJpegCopy(mediaId: string, extension: string): Promise<string> {
  const sourcePath = mediaFilePath(`${mediaId}.${extension}`);
  const jpegFileName = `${mediaId}.jpg`;
  const tempPath = mediaFilePath(`${mediaId}.jpg.${randomBase62(12)}.tmp`);

  try {
    await sharp(sourcePath).jpeg({ quality: 90 }).toFile(tempPath);
    renameSync(tempPath, mediaFilePath(jpegFileName));
  } catch {
    rmSync(tempPath, { force: true });
    throw new ToolError(`Could not convert media ${mediaId} to JPEG`);
  }

  db.update(uploads)
    .set({ hasJpegCopy: true })
    .where(eq(uploads.mediaId, mediaId))
    .run();

  return jpegFileName;
}

async function resolveUploadItem(
  mediaId: string,
  platform: "facebook" | "instagram",
  nowMs: number,
): Promise<ResolvedMedia> {
  const row = db
    .select()
    .from(uploads)
    .where(eq(uploads.mediaId, mediaId))
    .get();

  if (!row) {
    throw new ToolError(`Unknown media ${mediaId}`);
  }

  if (row.receivedAt === null) {
    if (nowMs < row.linkExpiresAt || isUploadInFlight(row.mediaId)) {
      throw new ToolError(`Media ${row.mediaId} has no file yet`);
    }
    throw new ToolError(`Unknown media ${row.mediaId}`);
  }

  if (nowMs - row.receivedAt >= SEVEN_DAYS_MS) {
    throw new ToolError(`Unknown media ${row.mediaId}`);
  }

  const kind: "image" | "video" = row.type.startsWith("image/") ? "image" : "video";

  if (!needsJpegCopy(row.type, platform)) {
    return {
      url: publicMediaUrl(`${row.mediaId}.${row.extension}`),
      kind,
      source: "upload",
    };
  }

  if (row.hasJpegCopy) {
    return {
      url: publicMediaUrl(`${row.mediaId}.jpg`),
      kind,
      source: "upload",
    };
  }

  const jpegFileName = await ensureJpegCopy(row.mediaId, row.extension);
  return {
    url: publicMediaUrl(jpegFileName),
    kind,
    source: "upload",
  };
}

export async function resolveMediaItems(
  items: string[],
  platform: "facebook" | "instagram",
  options?: ResolveMediaOptions,
): Promise<ResolvedMedia[]> {
  const now = options?.now ?? Date.now;
  const { publicUrl } = getEnv();
  const resolved: ResolvedMedia[] = [];

  for (const item of items) {
    if (/^http:\/\//i.test(item)) {
      throw new ToolError("Media URLs must use https://");
    }

    const own = parseOwnMediaUrl(item, publicUrl);
    if (own.isOwnMedia) {
      if (!own.mediaId) {
        throw new ToolError(`Unknown media ${item}`);
      }
      resolved.push(await resolveUploadItem(own.mediaId, platform, now()));
      continue;
    }

    if (/^https:\/\//i.test(item)) {
      resolved.push({
        url: item,
        kind: "unknown",
        source: "outside",
      });
      continue;
    }

    resolved.push(await resolveUploadItem(item, platform, now()));
  }

  return resolved;
}
