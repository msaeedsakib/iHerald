import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { db } from "../../db/client";
import { uploads } from "../../db/schema";
import { getEnv } from "../../env";
import { randomBase62, sha256Hex } from "../../lib/crypto";
import {
  ACCEPTED_UPLOAD_TYPES,
  UPLOAD_LINK_TTL_MS,
  UPLOAD_TYPE_EXTENSIONS,
  isAcceptedUploadType,
  publicMediaUrl,
} from "../../media/uploads";
import { ToolError, toolHandler } from "../result";

const MEDIA_ID_LENGTH = 22;
const UPLOAD_TOKEN_LENGTH = 32;
const MAX_FILE_NAME_LENGTH = 255;

export type CreateUploadInput = {
  file_name: string;
  type: string;
};

export type CreateUploadResult = {
  upload_url: string;
  media_id: string;
  url: string;
  file_name: string;
  expires_at: string;
};

export type CreateUploadOptions = {
  now?: () => number;
};

export async function createUpload(
  input: CreateUploadInput,
  options?: CreateUploadOptions,
): Promise<CreateUploadResult> {
  if (
    typeof input.file_name !== "string" ||
    input.file_name.trim().length === 0 ||
    input.file_name.length > MAX_FILE_NAME_LENGTH
  ) {
    throw new ToolError("file_name must be 1 to 255 characters");
  }

  if (typeof input.type !== "string" || !isAcceptedUploadType(input.type)) {
    throw new ToolError(
      "type must be one of image/jpeg, image/png, image/webp, video/mp4, video/quicktime",
    );
  }

  const mediaId = randomBase62(MEDIA_ID_LENGTH);
  const uploadToken = randomBase62(UPLOAD_TOKEN_LENGTH);
  const uploadTokenHash = sha256Hex(uploadToken);
  const extension = UPLOAD_TYPE_EXTENSIONS[input.type];
  const createdAt = (options?.now ?? Date.now)();
  const linkExpiresAt = createdAt + UPLOAD_LINK_TTL_MS;

  db.insert(uploads)
    .values({
      mediaId,
      uploadTokenHash,
      fileName: input.file_name,
      type: input.type,
      extension,
      linkExpiresAt,
      size: null,
      receivedAt: null,
      hasJpegCopy: false,
      createdAt,
    })
    .run();

  const { publicUrl } = getEnv();
  return {
    upload_url: `${publicUrl}/upload/${uploadToken}`,
    media_id: mediaId,
    url: publicMediaUrl(`${mediaId}.${extension}`),
    file_name: input.file_name,
    expires_at: new Date(linkExpiresAt).toISOString(),
  };
}

export function registerCreateUpload(server: McpServer): void {
  server.registerTool(
    "create_upload",
    {
      description:
        "Create a one-time upload URL valid for 15 minutes for a local image or video file.",
      inputSchema: {
        file_name: z
          .string()
          .min(1)
          .max(MAX_FILE_NAME_LENGTH)
          .describe("Original file name, kept only to show back to the agent (1 to 255 characters)."),
        type: z
          .enum(ACCEPTED_UPLOAD_TYPES)
          .describe("Declared MIME type of the file to upload."),
      },
    },
    toolHandler(async (args) => createUpload(args)),
  );
}
