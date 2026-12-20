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
import { fbCreatePost } from "./fb-create-post";

const originalFetch = globalThis.fetch;

const PAGE_ID = "102938475610293";
const PAGE_TOKEN = "EAAPageToken_fb_create_post";

function clearMediaFiles(): void {
  const { stateDir } = getEnv();
  for (const name of readdirSync(stateDir)) {
    if (!name.startsWith("iherald.db")) {
      rmSync(mediaFilePath(name), { force: true });
    }
  }
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  dropPageCache();
  db.delete(businesses).run();
  db.delete(accessKeys).run();
  db.delete(uploads).run();
  clearMediaFiles();
});

function mockFetch(
  fn: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
) {
  globalThis.fetch = fn as typeof fetch;
}

function seedBusinessAndKey(): string {
  const key = "ihk_FbCreatePostTestKey00000001";
  db.insert(accessKeys)
    .values({
      name: "Test Agent",
      keyHash: sha256Hex(key),
      createdAt: Date.now(),
      lastUsedAt: null,
    })
    .run();

  const bizToken = "EAAFbCreatePostBizToken_8888";
  db.insert(businesses)
    .values({
      name: "Irixsoft",
      tokenCiphertext: encryptToken(bizToken),
      tokenHash: sha256Hex(bizToken),
      tokenEnding: "8888",
      shieldColour: "#2A4B9B",
      createdAt: 1_000,
    })
    .run();

  return key;
}

async function makePngBytes(): Promise<Uint8Array<ArrayBuffer>> {
  const buf = await sharp({
    create: {
      width: 24,
      height: 18,
      channels: 4,
      background: { r: 42, g: 75, b: 155, alpha: 1 },
    },
  })
    .png()
    .toBuffer();
  return Uint8Array.from(buf);
}

async function makeWebpBytes(): Promise<Uint8Array<ArrayBuffer>> {
  const buf = await sharp({
    create: {
      width: 24,
      height: 18,
      channels: 3,
      background: { r: 47, g: 125, b: 85 },
    },
  })
    .webp()
    .toBuffer();
  return Uint8Array.from(buf);
}

async function uploadFixture(
  fileName: string,
  type: "image/jpeg" | "image/png" | "image/webp" | "video/mp4" | "video/quicktime",
  bytes: Uint8Array<ArrayBuffer>,
  atMs: number,
) {
  const created = await createUpload({ file_name: fileName, type }, { now: () => atMs });
  const token = created.upload_url.split("/upload/")[1]!;
  const putRes = await handleUploadPut(
    new Request(created.upload_url, {
      method: "PUT",
      headers: { "content-type": type },
      body: bytes,
    }),
    token,
    { now: () => atMs },
  );
  expect(putRes.status).toBe(201);
  return created;
}

async function callFbCreatePostViaMcp(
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
        params: { name: "fb_create_post", arguments: args },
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

describe("fb_create_post", () => {
  test("text without message, link with media, video with two items, images with an uploaded video, and kind poll are each refused with no Meta call", async () => {
    const key = seedBusinessAndKey();
    const nowMs = Date.now();

    const videoUpload = await uploadFixture(
      "clip.mp4",
      "video/mp4",
      new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]),
      nowMs,
    );
    const imageUpload = await uploadFixture("photo.png", "image/png", await makePngBytes(), nowMs);

    let metaCalls = 0;
    mockFetch(async () => {
      metaCalls += 1;
      throw new Error("Meta should not be called");
    });

    await expect(fbCreatePost({ page_id: PAGE_ID, kind: "text" })).rejects.toThrow(ToolError);
    await expect(fbCreatePost({ page_id: PAGE_ID, kind: "text", message: "   " })).rejects.toThrow(
      ToolError,
    );
    await expect(
      fbCreatePost({
        page_id: PAGE_ID,
        kind: "text",
        message: "Hello",
        link: "https://example.com",
      }),
    ).rejects.toThrow(ToolError);
    await expect(
      fbCreatePost({
        page_id: PAGE_ID,
        kind: "link",
        link: "https://example.com",
        media: [imageUpload.media_id],
      }),
    ).rejects.toThrow(ToolError);
    await expect(
      fbCreatePost({
        page_id: PAGE_ID,
        kind: "link",
        link: "not-a-url",
      }),
    ).rejects.toThrow(ToolError);
    await expect(
      fbCreatePost({
        page_id: PAGE_ID,
        kind: "video",
        media: [videoUpload.media_id, "https://example.com/second.mp4"],
      }),
    ).rejects.toThrow(ToolError);
    await expect(
      fbCreatePost({
        page_id: PAGE_ID,
        kind: "video",
        media: [imageUpload.media_id],
      }),
    ).rejects.toThrow(ToolError);
    await expect(
      fbCreatePost({
        page_id: PAGE_ID,
        kind: "images",
        media: [videoUpload.media_id],
      }),
    ).rejects.toThrow(ToolError);
    await expect(
      fbCreatePost({
        page_id: PAGE_ID,
        kind: "images",
        media: [],
      }),
    ).rejects.toThrow(ToolError);
    await expect(
      fbCreatePost({
        page_id: PAGE_ID,
        kind: "poll",
        message: "Pick one",
      }),
    ).rejects.toThrow(ToolError);

    const mcpPoll = await callFbCreatePostViaMcp(key, {
      page_id: PAGE_ID,
      kind: "poll",
      message: "Pick one",
    });
    expect(mcpPoll.isError).toBe(true);

    const mcpExtraOption = await callFbCreatePostViaMcp(key, {
      page_id: PAGE_ID,
      kind: "text",
      message: "Hello",
      location: "Dubai",
    });
    expect(mcpExtraOption.isError).toBe(true);

    const mcpTextNoMsg = await callFbCreatePostViaMcp(key, {
      page_id: PAGE_ID,
      kind: "text",
    });
    expect(mcpTextNoMsg.isError).toBe(true);

    const mcpLinkWithMedia = await callFbCreatePostViaMcp(key, {
      page_id: PAGE_ID,
      kind: "link",
      link: "https://example.com",
      media: [imageUpload.media_id],
    });
    expect(mcpLinkWithMedia.isError).toBe(true);

    const mcpVideoTwo = await callFbCreatePostViaMcp(key, {
      page_id: PAGE_ID,
      kind: "video",
      media: [videoUpload.media_id, "https://example.com/b.mp4"],
    });
    expect(mcpVideoTwo.isError).toBe(true);

    const mcpImagesWithVideo = await callFbCreatePostViaMcp(key, {
      page_id: PAGE_ID,
      kind: "images",
      media: [videoUpload.media_id],
    });
    expect(mcpImagesWithVideo.isError).toBe(true);

    expect(metaCalls).toBe(0);
  });

  test("with the clock injected, schedule_time exactly 10 minutes ahead and exactly 30 days ahead are accepted, while 9 minutes 59 seconds ahead, 30 days and 1 second ahead, and 2026-12-25T09:00:00 (no offset) are refused", async () => {
    seedBusinessAndKey();
    const nowMs = Date.parse("2026-12-20T20:00:00.000Z");
    const now = () => nowMs;

    const feedBodies: URLSearchParams[] = [];
    let metaCalls = 0;

    mockFetch(async (input, init) => {
      metaCalls += 1;
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [{ id: PAGE_ID, name: "Irixsoft", access_token: PAGE_TOKEN }],
        });
      }

      if (url.pathname === `/v27.0/${PAGE_ID}/feed`) {
        feedBodies.push(new URLSearchParams(typeof init?.body === "string" ? init.body : ""));
        return Response.json({ id: `${PAGE_ID}_sched_${feedBodies.length}` });
      }

      throw new Error(`Unexpected Meta URL: ${url.toString()}`);
    });

    await expect(
      fbCreatePost(
        {
          page_id: PAGE_ID,
          kind: "text",
          message: "Too soon",
          schedule_time: "2026-12-20T20:09:59Z",
        },
        { now },
      ),
    ).rejects.toThrow(ToolError);

    await expect(
      fbCreatePost(
        {
          page_id: PAGE_ID,
          kind: "text",
          message: "Too far",
          schedule_time: "2027-01-19T20:00:01Z",
        },
        { now },
      ),
    ).rejects.toThrow(ToolError);

    await expect(
      fbCreatePost(
        {
          page_id: PAGE_ID,
          kind: "text",
          message: "No offset",
          schedule_time: "2026-12-25T09:00:00",
        },
        { now },
      ),
    ).rejects.toThrow(ToolError);

    expect(metaCalls).toBe(0);

    const minBoundary = await fbCreatePost(
      {
        page_id: PAGE_ID,
        kind: "text",
        message: "Ten minutes ahead",
        schedule_time: "2026-12-20T22:10:00+02:00",
      },
      { now },
    );
    expect(minBoundary).toEqual({
      id: `${PAGE_ID}_sched_1`,
      schedule_time: "2026-12-20T20:10:00.000Z",
    });
    expect(feedBodies[0]?.get("published")).toBe("false");
    expect(feedBodies[0]?.get("scheduled_publish_time")).toBe(
      String(Date.parse("2026-12-20T20:10:00.000Z") / 1000),
    );

    const maxBoundary = await fbCreatePost(
      {
        page_id: PAGE_ID,
        kind: "text",
        message: "Thirty days ahead",
        schedule_time: "2027-01-19T20:00:00Z",
      },
      { now },
    );
    expect(maxBoundary).toEqual({
      id: `${PAGE_ID}_sched_2`,
      schedule_time: "2027-01-19T20:00:00.000Z",
    });
    expect(feedBodies[1]?.get("published")).toBe("false");
    expect(feedBodies[1]?.get("scheduled_publish_time")).toBe(
      String(Date.parse("2027-01-19T20:00:00.000Z") / 1000),
    );
  });

  test('two images make two photos calls with published=false and one feed call with attached_media[0] and attached_media[1] as {"media_fbid":"<id>"} and message, returning the feed post id', async () => {
    seedBusinessAndKey();
    const nowMs = Date.parse("2026-12-20T20:00:00.000Z");
    const pngUpload = await uploadFixture("first.png", "image/png", await makePngBytes(), nowMs);
    const outsideUrl = "https://example.com/second.jpg";

    const calls: Array<{ pathname: string; method: string; body: URLSearchParams }> = [];
    let photoCount = 0;

    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [{ id: PAGE_ID, name: "Irixsoft", access_token: PAGE_TOKEN }],
        });
      }

      const body = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
      calls.push({ pathname: url.pathname, method: init?.method ?? "GET", body });

      if (url.pathname === `/v27.0/${PAGE_ID}/photos`) {
        photoCount += 1;
        return Response.json({ id: `photo_${photoCount}` });
      }

      if (url.pathname === `/v27.0/${PAGE_ID}/feed`) {
        return Response.json({ id: `${PAGE_ID}_multi_1` });
      }

      throw new Error(`Unexpected Meta URL: ${url.toString()}`);
    });

    const result = await fbCreatePost(
      {
        page_id: PAGE_ID,
        kind: "images",
        media: [pngUpload.media_id, outsideUrl],
        message: "Two photos",
      },
      { now: () => nowMs + 1_000 },
    );

    expect(result).toEqual({ id: `${PAGE_ID}_multi_1` });
    expect("schedule_time" in result).toBe(false);
    expect(calls).toHaveLength(3);

    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.pathname).toBe(`/v27.0/${PAGE_ID}/photos`);
    expect(calls[0]?.body.get("access_token")).toBe(PAGE_TOKEN);
    expect(calls[0]?.body.get("url")).toBe(pngUpload.url);
    expect(calls[0]?.body.get("published")).toBe("false");
    expect(calls[0]?.body.get("temporary")).toBeNull();

    expect(calls[1]?.method).toBe("POST");
    expect(calls[1]?.pathname).toBe(`/v27.0/${PAGE_ID}/photos`);
    expect(calls[1]?.body.get("access_token")).toBe(PAGE_TOKEN);
    expect(calls[1]?.body.get("url")).toBe(outsideUrl);
    expect(calls[1]?.body.get("published")).toBe("false");
    expect(calls[1]?.body.get("temporary")).toBeNull();

    expect(calls[2]?.method).toBe("POST");
    expect(calls[2]?.pathname).toBe(`/v27.0/${PAGE_ID}/feed`);
    expect(calls[2]?.body.get("access_token")).toBe(PAGE_TOKEN);
    expect(calls[2]?.body.get("message")).toBe("Two photos");
    expect(calls[2]?.body.get("attached_media[0]")).toBe('{"media_fbid":"photo_1"}');
    expect(calls[2]?.body.get("attached_media[1]")).toBe('{"media_fbid":"photo_2"}');
    expect(calls[2]?.body.get("published")).toBeNull();
    expect(calls[2]?.body.get("scheduled_publish_time")).toBeNull();
    expect(calls[2]?.body.get("unpublished_content_type")).toBeNull();
  });

  test("a scheduled single-image post sends temporary=true on the photo, and published=false, scheduled_publish_time (Unix seconds) and unpublished_content_type=SCHEDULED on the feed post, and returns schedule_time", async () => {
    seedBusinessAndKey();
    const nowMs = Date.parse("2026-12-20T20:00:00.000Z");
    const webpUpload = await uploadFixture("hero.webp", "image/webp", await makeWebpBytes(), nowMs);

    const calls: Array<{ pathname: string; method: string; body: URLSearchParams }> = [];

    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [{ id: PAGE_ID, name: "Irixsoft", access_token: PAGE_TOKEN }],
        });
      }

      const body = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
      calls.push({ pathname: url.pathname, method: init?.method ?? "GET", body });

      if (url.pathname === `/v27.0/${PAGE_ID}/photos`) {
        return Response.json({ id: "photo_sched_1" });
      }

      if (url.pathname === `/v27.0/${PAGE_ID}/feed`) {
        return Response.json({ id: `${PAGE_ID}_sched_img_1` });
      }

      throw new Error(`Unexpected Meta URL: ${url.toString()}`);
    });

    const result = await fbCreatePost(
      {
        page_id: PAGE_ID,
        kind: "images",
        media: [webpUpload.media_id],
        message: "Scheduled launch",
        schedule_time: "2026-12-21T09:00:00Z",
      },
      { now: () => nowMs + 1_000 },
    );

    const expectedUnix = Date.parse("2026-12-21T09:00:00.000Z") / 1000;
    expect(result).toEqual({
      id: `${PAGE_ID}_sched_img_1`,
      schedule_time: "2026-12-21T09:00:00.000Z",
    });
    expect(calls).toHaveLength(2);

    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.pathname).toBe(`/v27.0/${PAGE_ID}/photos`);
    expect(calls[0]?.body.get("access_token")).toBe(PAGE_TOKEN);
    expect(calls[0]?.body.get("url")).toBe(`https://iherald.test/media/${webpUpload.media_id}.jpg`);
    expect(calls[0]?.body.get("published")).toBe("false");
    expect(calls[0]?.body.get("temporary")).toBe("true");

    expect(calls[1]?.method).toBe("POST");
    expect(calls[1]?.pathname).toBe(`/v27.0/${PAGE_ID}/feed`);
    expect(calls[1]?.body.get("access_token")).toBe(PAGE_TOKEN);
    expect(calls[1]?.body.get("message")).toBe("Scheduled launch");
    expect(calls[1]?.body.get("attached_media[0]")).toBe('{"media_fbid":"photo_sched_1"}');
    expect(calls[1]?.body.get("published")).toBe("false");
    expect(calls[1]?.body.get("scheduled_publish_time")).toBe(String(expectedUnix));
    expect(calls[1]?.body.get("unpublished_content_type")).toBe("SCHEDULED");
  });

  test("a video post sends file_url and description to /{page-id}/videos and returns the video id", async () => {
    seedBusinessAndKey();
    const nowMs = Date.parse("2026-12-20T20:00:00.000Z");
    const videoUpload = await uploadFixture(
      "demo.mp4",
      "video/mp4",
      new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]),
      nowMs,
    );

    const calls: Array<{ pathname: string; method: string; body: URLSearchParams }> = [];

    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [{ id: PAGE_ID, name: "Irixsoft", access_token: PAGE_TOKEN }],
        });
      }

      const body = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
      calls.push({ pathname: url.pathname, method: init?.method ?? "GET", body });

      if (url.pathname === `/v27.0/${PAGE_ID}/videos`) {
        return Response.json({ id: "987654321000" });
      }

      throw new Error(`Unexpected Meta URL: ${url.toString()}`);
    });

    const result = await fbCreatePost(
      {
        page_id: PAGE_ID,
        kind: "video",
        media: [videoUpload.media_id],
        message: "Product demo clip",
      },
      { now: () => nowMs + 1_000 },
    );

    expect(result).toEqual({ id: "987654321000" });
    expect("schedule_time" in result).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.pathname).toBe(`/v27.0/${PAGE_ID}/videos`);
    expect(calls[0]?.body.get("access_token")).toBe(PAGE_TOKEN);
    expect(calls[0]?.body.get("file_url")).toBe(videoUpload.url);
    expect(calls[0]?.body.get("description")).toBe("Product demo clip");
    expect(calls[0]?.body.get("message")).toBeNull();
  });

  test("a text post sends only message to /feed, and a link post sends link and message", async () => {
    const key = seedBusinessAndKey();
    const calls: Array<{ pathname: string; method: string; body: URLSearchParams }> = [];

    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [{ id: PAGE_ID, name: "Irixsoft", access_token: PAGE_TOKEN }],
        });
      }

      if (url.pathname === `/v27.0/${PAGE_ID}/feed`) {
        const body = new URLSearchParams(typeof init?.body === "string" ? init.body : "");
        calls.push({ pathname: url.pathname, method: init?.method ?? "GET", body });
        return Response.json({ id: `${PAGE_ID}_post_${calls.length}` });
      }

      throw new Error(`Unexpected Meta URL: ${url.toString()}`);
    });

    const textCall = await callFbCreatePostViaMcp(key, {
      page_id: PAGE_ID,
      kind: "text",
      message: "New launch is live.",
    });
    expect(textCall.isError).toBeUndefined();
    expect(JSON.parse(textCall.text)).toEqual({ id: `${PAGE_ID}_post_1` });
    expect(calls[0]?.method).toBe("POST");
    expect(calls[0]?.pathname).toBe(`/v27.0/${PAGE_ID}/feed`);
    expect([...calls[0]!.body.keys()].sort()).toEqual(["access_token", "message"]);
    expect(calls[0]?.body.get("access_token")).toBe(PAGE_TOKEN);
    expect(calls[0]?.body.get("message")).toBe("New launch is live.");

    const linkCall = await callFbCreatePostViaMcp(key, {
      page_id: PAGE_ID,
      kind: "link",
      link: "https://irixsoft.com/launch",
      message: "Read the release notes.",
    });
    expect(linkCall.isError).toBeUndefined();
    expect(JSON.parse(linkCall.text)).toEqual({ id: `${PAGE_ID}_post_2` });
    expect(calls[1]?.method).toBe("POST");
    expect(calls[1]?.pathname).toBe(`/v27.0/${PAGE_ID}/feed`);
    expect([...calls[1]!.body.keys()].sort()).toEqual(["access_token", "link", "message"]);
    expect(calls[1]?.body.get("access_token")).toBe(PAGE_TOKEN);
    expect(calls[1]?.body.get("link")).toBe("https://irixsoft.com/launch");
    expect(calls[1]?.body.get("message")).toBe("Read the release notes.");
  });
});
