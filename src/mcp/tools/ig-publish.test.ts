import { afterEach, describe, expect, test } from "bun:test";
import { readdirSync, rmSync } from "node:fs";
import sharp from "sharp";
import { db } from "../../db/client";
import { accessKeys, businesses, uploads } from "../../db/schema";
import { getEnv } from "../../env";
import { sha256Hex } from "../../lib/crypto";
import { encryptToken } from "../../lib/token-crypto";
import { handleUploadPut, mediaFilePath } from "../../media/uploads";
import { dropPageCache } from "../../meta/page-cache";
import { handleMcpRequest } from "../endpoint";
import { ToolError } from "../result";
import { createUpload } from "./create-upload";
import { igPublish } from "./ig-publish";

const originalFetch = globalThis.fetch;

const IG_USER_ID = "17841400123456789";
const PAGE_ID = "102938475610293";
const PAGE_TOKEN = "EAAPageToken_ig_publish";
const BIZ_TOKEN = "EAAIgPublishBizToken_8888";

function mockFetch(
  fn: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
) {
  globalThis.fetch = fn as typeof fetch;
}

function clearMediaFiles(): void {
  const { stateDir } = getEnv();
  for (const name of readdirSync(stateDir)) {
    if (!name.startsWith("iherald.db")) {
      rmSync(mediaFilePath(name), { force: true });
    }
  }
}

function seedBusinessAndKey(): string {
  const key = "ihk_IgPublishTestKey000000000001";
  db.insert(accessKeys)
    .values({
      name: "Test Agent",
      keyHash: sha256Hex(key),
      createdAt: Date.now(),
      lastUsedAt: null,
    })
    .run();

  db.insert(businesses)
    .values({
      name: "Irixsoft",
      tokenCiphertext: encryptToken(BIZ_TOKEN),
      tokenHash: sha256Hex(BIZ_TOKEN),
      tokenEnding: "8888",
      shieldColour: "#2A4B9B",
      createdAt: 1_000,
    })
    .run();

  return key;
}

function extractToken(uploadUrl: string): string {
  return uploadUrl.split("/upload/")[1]!;
}

async function makePngBytes(): Promise<Uint8Array<ArrayBuffer>> {
  const buf = await sharp({
    create: {
      width: 32,
      height: 24,
      channels: 4,
      background: { r: 42, g: 75, b: 155, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  return Uint8Array.from(buf);
}

async function uploadFixture(
  fileName: string,
  type: "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "video/quicktime",
  bytes: Uint8Array<ArrayBuffer>,
  nowMs: number,
) {
  const created = await createUpload({ file_name: fileName, type }, { now: () => nowMs });
  const putRes = await handleUploadPut(
    new Request(created.upload_url, {
      method: "PUT",
      headers: { "content-type": type },
      body: bytes,
    }),
    extractToken(created.upload_url),
    { now: () => nowMs + 1_000 },
  );
  expect(putRes.status).toBe(201);
  return created;
}

function parseFormBody(init?: RequestInit): URLSearchParams {
  if (typeof init?.body === "string") {
    return new URLSearchParams(init.body);
  }
  return new URLSearchParams();
}

function accountsResponse(): Response {
  return Response.json({
    data: [
      {
        id: PAGE_ID,
        name: "Irixsoft",
        access_token: PAGE_TOKEN,
        instagram_business_account: {
          id: IG_USER_ID,
          username: "irixsoft",
        },
      },
    ],
  });
}

async function callIgPublishViaMcp(
  key: string,
  args: Record<string, unknown>,
): Promise<{
  isError?: boolean;
  text: string;
}> {
  const response = await handleMcpRequest(
    new Request("https://iherald.test/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "ig_publish", arguments: args },
      }),
    }),
  );

  expect(response.status).toBe(200);
  const raw = await response.text();
  const dataLines = raw
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice("data:".length).trim())
    .filter((line) => line.length > 0);
  const rpc = JSON.parse(dataLines[dataLines.length - 1]!) as {
    result: {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
  };

  return {
    isError: rpc.result.isError,
    text: rpc.result.content[0]!.text,
  };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  dropPageCache();
  db.delete(businesses).run();
  db.delete(accessKeys).run();
  db.delete(uploads).run();
  clearMediaFiles();
});

describe("ig_publish", () => {
  test("a story with a caption, a carousel with 1 item and with 21 items, an image given an uploaded video, a reel given an uploaded image, and type post are each refused with no Meta call", async () => {
    const key = seedBusinessAndKey();
    const baseMs = Date.parse("2026-12-20T20:00:00.000Z");

    const imageUpload = await uploadFixture("photo.png", "image/png", await makePngBytes(), baseMs);
    const videoUpload = await uploadFixture(
      "clip.mp4",
      "video/mp4",
      new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]),
      baseMs,
    );

    let metaCalls = 0;
    mockFetch(async (input) => {
      metaCalls += 1;
      throw new Error(`Unexpected fetch: ${typeof input === "string" ? input : input.toString()}`);
    });

    const opts = { now: () => baseMs + 5_000 };

    await expect(
      igPublish(
        {
          instagram_account_id: IG_USER_ID,
          type: "story",
          media: [imageUpload.media_id],
          caption: "No captions on stories",
        },
        opts,
      ),
    ).rejects.toThrow(ToolError);

    await expect(
      igPublish(
        {
          instagram_account_id: IG_USER_ID,
          type: "carousel",
          media: ["https://example.com/1.jpg"],
        },
        opts,
      ),
    ).rejects.toThrow(ToolError);

    const twentyOneItems = Array.from({ length: 21 }, (_, i) => `https://example.com/${i}.jpg`);
    await expect(
      igPublish(
        {
          instagram_account_id: IG_USER_ID,
          type: "carousel",
          media: twentyOneItems,
        },
        opts,
      ),
    ).rejects.toThrow(ToolError);

    await expect(
      igPublish(
        {
          instagram_account_id: IG_USER_ID,
          type: "image",
          media: [videoUpload.media_id],
        },
        opts,
      ),
    ).rejects.toThrow(ToolError);

    await expect(
      igPublish(
        {
          instagram_account_id: IG_USER_ID,
          type: "reel",
          media: [imageUpload.media_id],
        },
        opts,
      ),
    ).rejects.toThrow(ToolError);

    await expect(
      igPublish(
        {
          instagram_account_id: IG_USER_ID,
          type: "post",
          media: [imageUpload.media_id],
        },
        opts,
      ),
    ).rejects.toThrow(ToolError);

    const mcpPostRefused = await callIgPublishViaMcp(key, {
      instagram_account_id: IG_USER_ID,
      type: "post",
      media: [imageUpload.media_id],
    });
    expect(mcpPostRefused.isError).toBe(true);

    expect(metaCalls).toBe(0);
  });

  test("an image call carrying schedule_time is refused over MCP with no Meta call instead of publishing at once", async () => {
    const key = seedBusinessAndKey();

    let metaCalls = 0;
    mockFetch(async (input) => {
      metaCalls += 1;
      throw new Error(`Unexpected fetch: ${typeof input === "string" ? input : input.toString()}`);
    });

    const refused = await callIgPublishViaMcp(key, {
      instagram_account_id: IG_USER_ID,
      type: "image",
      media: ["https://example.com/a.jpg"],
      schedule_time: "2026-12-25T09:00:00Z",
    });

    expect(refused.isError).toBe(true);
    expect(metaCalls).toBe(0);
  });

  test("an outside carousel URL whose HEAD says video/mp4 counts as a video, one whose HEAD fails but whose path ends .jpeg counts as an image, and one with neither is refused with Cannot tell whether <url> is an image or a video", async () => {
    seedBusinessAndKey();
    const videoUrl = "https://cdn.example.com/assets/clip-no-ext";
    const imageUrl = "https://cdn.example.com/photos/launch.jpeg?sig=abc";
    const unknownUrl = "https://cdn.example.com/assets/mystery";

    const containerPayloads: URLSearchParams[] = [];
    let metaCalls = 0;

    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.hostname === "cdn.example.com") {
        expect(init?.method).toBe("HEAD");
        if (url.toString() === videoUrl) {
          return new Response(null, {
            status: 200,
            headers: { "content-type": "video/mp4" },
          });
        }
        if (url.toString() === imageUrl) {
          throw new Error("HEAD connection refused");
        }
        if (url.toString() === unknownUrl) {
          return new Response(null, {
            status: 200,
            headers: { "content-type": "application/octet-stream" },
          });
        }
      }

      metaCalls += 1;

      if (url.pathname === "/v27.0/me/accounts") {
        return accountsResponse();
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media` && init?.method === "POST") {
        const body = parseFormBody(init);
        containerPayloads.push(body);
        return Response.json({ id: `container_${containerPayloads.length}` });
      }

      if (url.pathname === "/v27.0/container_1" && init?.method === "GET") {
        return Response.json({ status_code: "FINISHED", status: "Finished" });
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media_publish` && init?.method === "POST") {
        return Response.json({ id: "ig_media_carousel_1" });
      }

      if (url.pathname === "/v27.0/ig_media_carousel_1" && init?.method === "GET") {
        return Response.json({ permalink: "https://www.instagram.com/p/CAROUSEL1/" });
      }

      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url.toString()}`);
    });

    try {
      await igPublish({
        instagram_account_id: IG_USER_ID,
        type: "carousel",
        media: [imageUrl, unknownUrl],
      });
      throw new Error("Expected ToolError for unidentifiable URL");
    } catch (error) {
      expect(error).toBeInstanceOf(ToolError);
      expect((error as ToolError).message).toBe(
        `Cannot tell whether ${unknownUrl} is an image or a video`,
      );
    }
    expect(metaCalls).toBe(0);

    const result = await igPublish(
      {
        instagram_account_id: IG_USER_ID,
        type: "carousel",
        media: [videoUrl, imageUrl],
      },
      { sleep: async () => {} },
    );

    expect(result).toEqual({
      media_id: "ig_media_carousel_1",
      permalink: "https://www.instagram.com/p/CAROUSEL1/",
    });

    expect(containerPayloads.length).toBe(3);
    expect(containerPayloads[0]!.get("is_carousel_item")).toBe("true");
    expect(containerPayloads[0]!.get("media_type")).toBe("VIDEO");
    expect(containerPayloads[0]!.get("video_url")).toBe(videoUrl);
    expect(containerPayloads[0]!.get("image_url")).toBeNull();

    expect(containerPayloads[1]!.get("is_carousel_item")).toBe("true");
    expect(containerPayloads[1]!.get("media_type")).toBeNull();
    expect(containerPayloads[1]!.get("image_url")).toBe(imageUrl);
    expect(containerPayloads[1]!.get("video_url")).toBeNull();
  });

  test("a carousel of one image and one video creates the image child with is_carousel_item=true, the video child with media_type=VIDEO and is_carousel_item=true, and the CAROUSEL parent only after the video child reports FINISHED", async () => {
    seedBusinessAndKey();
    const baseMs = Date.parse("2026-12-20T20:00:00.000Z");

    const pngUpload = await uploadFixture("slide1.png", "image/png", await makePngBytes(), baseMs);
    const mp4Upload = await uploadFixture(
      "slide2.mp4",
      "video/mp4",
      new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]),
      baseMs,
    );

    const events: string[] = [];
    const mediaRequests: URLSearchParams[] = [];
    let videoPollCount = 0;
    let currentMs = baseMs + 5_000;
    const sleeps: number[] = [];

    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return accountsResponse();
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media` && init?.method === "POST") {
        const body = parseFormBody(init);
        expect(body.get("access_token")).toBe(PAGE_TOKEN);
        mediaRequests.push(body);
        if (body.get("media_type") === "CAROUSEL") {
          events.push("create_parent");
          return Response.json({ id: "parent_carousel_1" });
        }
        if (body.get("media_type") === "VIDEO") {
          events.push("create_video_child");
          return Response.json({ id: "child_video_2" });
        }
        events.push("create_image_child");
        return Response.json({ id: "child_image_1" });
      }

      if (url.pathname === "/v27.0/child_video_2" && init?.method === "GET") {
        expect(url.searchParams.get("access_token")).toBe(PAGE_TOKEN);
        expect(url.searchParams.get("fields")).toBe("status_code,status");
        videoPollCount += 1;
        if (videoPollCount === 1) {
          events.push("poll_video_in_progress");
          return Response.json({ status_code: "IN_PROGRESS", status: "Processing" });
        }
        events.push("poll_video_finished");
        return Response.json({ status_code: "FINISHED", status: "Finished" });
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media_publish` && init?.method === "POST") {
        const body = parseFormBody(init);
        expect(body.get("access_token")).toBe(PAGE_TOKEN);
        expect(body.get("creation_id")).toBe("parent_carousel_1");
        events.push("publish");
        return Response.json({ id: "ig_carousel_published_1" });
      }

      if (url.pathname === "/v27.0/ig_carousel_published_1" && init?.method === "GET") {
        expect(url.searchParams.get("access_token")).toBe(PAGE_TOKEN);
        expect(url.searchParams.get("fields")).toBe("permalink");
        events.push("read_permalink");
        return Response.json({ permalink: "https://www.instagram.com/p/MIXED1/" });
      }

      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url.toString()}`);
    });

    const result = await igPublish(
      {
        instagram_account_id: IG_USER_ID,
        type: "carousel",
        media: [pngUpload.media_id, mp4Upload.media_id],
        caption: "Behind the scenes.",
      },
      {
        now: () => currentMs,
        sleep: async (ms) => {
          sleeps.push(ms);
          currentMs += ms;
        },
      },
    );

    expect(result).toEqual({
      media_id: "ig_carousel_published_1",
      permalink: "https://www.instagram.com/p/MIXED1/",
    });

    expect(events).toEqual([
      "create_image_child",
      "create_video_child",
      "poll_video_in_progress",
      "poll_video_finished",
      "create_parent",
      "publish",
      "read_permalink",
    ]);
    expect(sleeps).toEqual([5_000]);

    expect(mediaRequests[0]!.get("is_carousel_item")).toBe("true");
    expect(mediaRequests[0]!.get("image_url")).toBe(
      `https://iherald.test/media/${pngUpload.media_id}.jpg`,
    );
    expect(mediaRequests[0]!.get("media_type")).toBeNull();

    expect(mediaRequests[1]!.get("is_carousel_item")).toBe("true");
    expect(mediaRequests[1]!.get("media_type")).toBe("VIDEO");
    expect(mediaRequests[1]!.get("video_url")).toBe(mp4Upload.url);

    expect(mediaRequests[2]!.get("media_type")).toBe("CAROUSEL");
    expect(mediaRequests[2]!.get("children")).toBe("child_image_1,child_video_2");
    expect(mediaRequests[2]!.get("caption")).toBe("Behind the scenes.");
  });

  test("a reel whose container reports IN_PROGRESS twice and then FINISHED is polled at 5-second steps, published once, and returns media_id and permalink", async () => {
    seedBusinessAndKey();
    let currentMs = Date.parse("2026-12-20T20:00:00.000Z");
    const pollTimes: number[] = [];
    const sleeps: number[] = [];
    let publishCalls = 0;

    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return accountsResponse();
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media` && init?.method === "POST") {
        const body = parseFormBody(init);
        expect(body.get("access_token")).toBe(PAGE_TOKEN);
        expect(body.get("media_type")).toBe("REELS");
        expect(body.get("video_url")).toBe("https://cdn.example.com/reel.mp4");
        expect(body.get("caption")).toBe("New reel");
        return Response.json({ id: "reel_container_1" });
      }

      if (url.pathname === "/v27.0/reel_container_1" && init?.method === "GET") {
        expect(url.searchParams.get("access_token")).toBe(PAGE_TOKEN);
        expect(url.searchParams.get("fields")).toBe("status_code,status");
        pollTimes.push(currentMs);
        if (pollTimes.length <= 2) {
          return Response.json({ status_code: "IN_PROGRESS", status: "Processing" });
        }
        return Response.json({ status_code: "FINISHED", status: "Finished" });
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media_publish` && init?.method === "POST") {
        const body = parseFormBody(init);
        expect(body.get("access_token")).toBe(PAGE_TOKEN);
        expect(body.get("creation_id")).toBe("reel_container_1");
        publishCalls += 1;
        return Response.json({ id: "ig_reel_42" });
      }

      if (url.pathname === "/v27.0/ig_reel_42" && init?.method === "GET") {
        expect(url.searchParams.get("access_token")).toBe(PAGE_TOKEN);
        expect(url.searchParams.get("fields")).toBe("permalink");
        return Response.json({ permalink: "https://www.instagram.com/reel/REEL42/" });
      }

      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url.toString()}`);
    });

    const result = await igPublish(
      {
        instagram_account_id: IG_USER_ID,
        type: "reel",
        media: ["https://cdn.example.com/reel.mp4"],
        caption: "New reel",
      },
      {
        now: () => currentMs,
        sleep: async (ms) => {
          sleeps.push(ms);
          currentMs += ms;
        },
      },
    );

    expect(sleeps).toEqual([5_000, 5_000]);
    expect(pollTimes.length).toBe(3);
    expect(pollTimes[1]! - pollTimes[0]!).toBe(5_000);
    expect(pollTimes[2]! - pollTimes[1]!).toBe(5_000);
    expect(publishCalls).toBe(1);
    expect(result).toEqual({
      media_id: "ig_reel_42",
      permalink: "https://www.instagram.com/reel/REEL42/",
    });
  });

  test("a video container reporting ERROR with a status subcode makes the call fail with that subcode, and media_publish is never called", async () => {
    seedBusinessAndKey();
    let publishCalls = 0;

    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return accountsResponse();
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media` && init?.method === "POST") {
        return Response.json({ id: "reel_err_container" });
      }

      if (url.pathname === "/v27.0/reel_err_container" && init?.method === "GET") {
        return Response.json({
          status_code: "ERROR",
          status: "Error: Unsupported video format (2207026)",
        });
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media_publish`) {
        publishCalls += 1;
        return Response.json({ id: "should_not_happen" });
      }

      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url.toString()}`);
    });

    try {
      await igPublish(
        {
          instagram_account_id: IG_USER_ID,
          type: "reel",
          media: ["https://cdn.example.com/broken.mp4"],
        },
        { sleep: async () => {} },
      );
      throw new Error("Expected ToolError for ERROR container");
    } catch (error) {
      expect(error).toBeInstanceOf(ToolError);
      const message = (error as ToolError).message;
      expect(message).toContain("2207026");
      expect(message).toContain("https://cdn.example.com/broken.mp4");
    }

    expect(publishCalls).toBe(0);
  });

  test("a container still IN_PROGRESS at 5 minutes makes the call fail as timed out, and media_publish is never called", async () => {
    seedBusinessAndKey();
    const startMs = Date.parse("2026-12-20T20:00:00.000Z");
    let currentMs = startMs;
    const sleeps: number[] = [];
    let publishCalls = 0;

    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return accountsResponse();
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media` && init?.method === "POST") {
        return Response.json({ id: "reel_slow_container" });
      }

      if (url.pathname === "/v27.0/reel_slow_container" && init?.method === "GET") {
        return Response.json({ status_code: "IN_PROGRESS", status: "Processing" });
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media_publish`) {
        publishCalls += 1;
        return Response.json({ id: "should_not_happen" });
      }

      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url.toString()}`);
    });

    try {
      await igPublish(
        {
          instagram_account_id: IG_USER_ID,
          type: "reel",
          media: ["https://cdn.example.com/slow.mp4"],
        },
        {
          now: () => currentMs,
          sleep: async (ms) => {
            sleeps.push(ms);
            currentMs += ms;
          },
        },
      );
      throw new Error("Expected ToolError for timeout");
    } catch (error) {
      expect(error).toBeInstanceOf(ToolError);
      const message = (error as ToolError).message;
      expect(message).toContain("timed out after 5 minutes");
      expect(message).toContain("https://cdn.example.com/slow.mp4");
    }

    expect(currentMs - startMs).toBe(5 * 60 * 1000);
    expect(sleeps.length).toBe(60);
    expect(sleeps.every((ms) => ms === 5_000)).toBe(true);
    expect(publishCalls).toBe(0);
  });

  test("a failing permalink read after a successful media_publish returns media_id with permalink: null", async () => {
    seedBusinessAndKey();

    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return accountsResponse();
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media` && init?.method === "POST") {
        return Response.json({ id: "img_container_1" });
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media_publish` && init?.method === "POST") {
        return Response.json({ id: "ig_live_999" });
      }

      if (url.pathname === "/v27.0/ig_live_999" && init?.method === "GET") {
        return Response.json(
          {
            error: {
              message: "Unsupported get request.",
              code: 100,
              error_subcode: 33,
            },
          },
          { status: 400 },
        );
      }

      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url.toString()}`);
    });

    const result = await igPublish({
      instagram_account_id: IG_USER_ID,
      type: "image",
      media: ["https://cdn.example.com/photo.jpg"],
      caption: "Live post",
    });

    expect(result).toEqual({
      media_id: "ig_live_999",
      permalink: null,
    });
  });

  test("a story with an uploaded video sends media_type=STORIES and video_url, and an image sends image_url and caption with no media_type", async () => {
    seedBusinessAndKey();
    const baseMs = Date.parse("2026-12-20T20:00:00.000Z");

    const videoUpload = await uploadFixture(
      "story.mp4",
      "video/mp4",
      new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]),
      baseMs,
    );
    const pngUpload = await uploadFixture("post.png", "image/png", await makePngBytes(), baseMs);

    const mediaBodies: URLSearchParams[] = [];

    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return accountsResponse();
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media` && init?.method === "POST") {
        const body = parseFormBody(init);
        expect(body.get("access_token")).toBe(PAGE_TOKEN);
        mediaBodies.push(body);
        return Response.json({ id: `container_${mediaBodies.length}` });
      }

      if (url.pathname === "/v27.0/container_1" && init?.method === "GET") {
        expect(url.searchParams.get("access_token")).toBe(PAGE_TOKEN);
        return Response.json({ status_code: "FINISHED", status: "Finished" });
      }

      if (url.pathname === `/v27.0/${IG_USER_ID}/media_publish` && init?.method === "POST") {
        const body = parseFormBody(init);
        return Response.json({ id: `published_${body.get("creation_id")}` });
      }

      if (url.pathname === "/v27.0/published_container_1" && init?.method === "GET") {
        return Response.json({ permalink: "https://www.instagram.com/stories/irixsoft/1/" });
      }

      if (url.pathname === "/v27.0/published_container_2" && init?.method === "GET") {
        return Response.json({ permalink: "https://www.instagram.com/p/IMAGE2/" });
      }

      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url.toString()}`);
    });

    const opts = { now: () => baseMs + 5_000, sleep: async () => {} };

    const storyResult = await igPublish(
      {
        instagram_account_id: IG_USER_ID,
        type: "story",
        media: [videoUpload.media_id],
      },
      opts,
    );

    expect(storyResult).toEqual({
      media_id: "published_container_1",
      permalink: "https://www.instagram.com/stories/irixsoft/1/",
    });

    expect(mediaBodies[0]!.get("media_type")).toBe("STORIES");
    expect(mediaBodies[0]!.get("video_url")).toBe(videoUpload.url);
    expect(mediaBodies[0]!.get("image_url")).toBeNull();
    expect(mediaBodies[0]!.get("caption")).toBeNull();

    const imageResult = await igPublish(
      {
        instagram_account_id: IG_USER_ID,
        type: "image",
        media: [pngUpload.media_id],
        caption: "Launch day",
      },
      opts,
    );

    expect(imageResult).toEqual({
      media_id: "published_container_2",
      permalink: "https://www.instagram.com/p/IMAGE2/",
    });

    expect(mediaBodies[1]!.get("media_type")).toBeNull();
    expect(mediaBodies[1]!.get("image_url")).toBe(
      `https://iherald.test/media/${pngUpload.media_id}.jpg`,
    );
    expect(mediaBodies[1]!.get("video_url")).toBeNull();
    expect(mediaBodies[1]!.get("caption")).toBe("Launch day");
  });
});
