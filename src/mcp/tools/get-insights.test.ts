import { afterEach, describe, expect, test } from "bun:test";
import { db } from "../../db/client";
import { accessKeys, businesses } from "../../db/schema";
import { sha256Hex } from "../../lib/crypto";
import { encryptToken } from "../../lib/token-crypto";
import { dropPageCache } from "../../meta/page-cache";
import { handleMcpRequest } from "../endpoint";
import { ToolError } from "../result";
import { getInsights, resolveInsightsRange } from "./get-insights";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  dropPageCache();
  db.delete(businesses).run();
  db.delete(accessKeys).run();
});

function mockFetch(
  fn: (input: string | URL | Request, init?: RequestInit) => Promise<Response>,
) {
  globalThis.fetch = fn as typeof fetch;
}

function seedBusinessAndKey(): { key: string; pageId: string; igUserId: string; pageToken: string } {
  const key = "ihk_GetInsightsTestKey0000000001";
  db.insert(accessKeys)
    .values({
      name: "Insights Test Agent",
      keyHash: sha256Hex(key),
      createdAt: Date.now(),
      lastUsedAt: null,
    })
    .run();

  const bizToken = "EAAGetInsightsBizToken_1234";
  db.insert(businesses)
    .values({
      name: "Irixsoft",
      tokenCiphertext: encryptToken(bizToken),
      tokenHash: sha256Hex(bizToken),
      tokenEnding: "1234",
      shieldColour: "#2A4B9B",
      createdAt: 1_000,
    })
    .run();

  return {
    key,
    pageId: "102938475610293",
    igUserId: "17841400123456789",
    pageToken: "EAAPageToken_insights",
  };
}

async function callGetInsightsViaMcp(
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
        params: { name: "get_insights", arguments: args },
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

describe("get_insights", () => {
  test("on 2026-12-21 (clock injected), the default range is since 2026-11-23 00:00 UTC and until 2026-12-21 00:00 UTC as Unix timestamps", async () => {
    const { pageId, igUserId, pageToken } = seedBusinessAndKey();
    const clock = { now: () => Date.parse("2026-12-21T15:45:30.000Z") };
    const expectedSince = Date.UTC(2026, 10, 23) / 1000;
    const expectedUntil = Date.UTC(2026, 11, 21) / 1000;

    expect(
      resolveInsightsRange({
        targetKind: "page",
        hasPostId: false,
        now: clock.now,
      }),
    ).toEqual({
      since: expectedSince,
      until: expectedUntil,
    });

    const insightRequests: URL[] = [];
    mockFetch(async (input) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [
            {
              id: pageId,
              name: "Irixsoft",
              access_token: pageToken,
              instagram_business_account: { id: igUserId, username: "irixsoft" },
            },
          ],
        });
      }
      if (url.pathname.endsWith("/insights")) {
        insightRequests.push(url);
        return Response.json({ data: [] });
      }
      throw new Error(`Unexpected URL: ${url.toString()}`);
    });

    await getInsights({ page_id: pageId }, clock);
    expect(insightRequests).toHaveLength(1);
    expect(insightRequests[0]!.pathname).toBe(`/v27.0/${pageId}/insights`);
    expect(insightRequests[0]!.searchParams.get("period")).toBe("day");
    expect(insightRequests[0]!.searchParams.get("since")).toBe(String(expectedSince));
    expect(insightRequests[0]!.searchParams.get("until")).toBe(String(expectedUntil));

    await getInsights({ page_id: pageId, post_id: `${pageId}_post_1` }, clock);
    expect(insightRequests).toHaveLength(2);
    expect(insightRequests[1]!.pathname).toBe(`/v27.0/${pageId}_post_1/insights`);
    expect(insightRequests[1]!.searchParams.get("since")).toBeNull();
    expect(insightRequests[1]!.searchParams.get("until")).toBeNull();
    expect(insightRequests[1]!.searchParams.get("period")).toBeNull();
  });

  test("for an Instagram account, 2026-11-21 to 2026-12-20 is accepted and sent as 2026-11-21 00:00 to 2026-12-21 00:00 UTC, and 2026-11-20 to 2026-12-20 is refused; for a Page, a 90-day span is accepted and a 91-day span is refused", async () => {
    const { pageId, igUserId, pageToken } = seedBusinessAndKey();
    const insightRequests: URL[] = [];
    let metaCalls = 0;

    mockFetch(async (input) => {
      metaCalls += 1;
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [
            {
              id: pageId,
              name: "Irixsoft",
              access_token: pageToken,
              instagram_business_account: { id: igUserId, username: "irixsoft" },
            },
          ],
        });
      }
      if (url.pathname.endsWith("/insights")) {
        insightRequests.push(url);
        return Response.json({ data: [] });
      }
      throw new Error(`Unexpected URL: ${url.toString()}`);
    });

    await expect(
      getInsights({
        instagram_account_id: igUserId,
        since: "2026-11-20",
        until: "2026-12-20",
      }),
    ).rejects.toThrow(ToolError);

    await expect(
      getInsights({
        page_id: pageId,
        since: "2026-09-21",
        until: "2026-12-20",
      }),
    ).rejects.toThrow(ToolError);

    expect(metaCalls).toBe(0);

    await getInsights({
      instagram_account_id: igUserId,
      since: "2026-11-21",
      until: "2026-12-20",
    });

    const igCalls = insightRequests.filter((u) => u.pathname === `/v27.0/${igUserId}/insights`);
    expect(igCalls).toHaveLength(2);
    for (const url of igCalls) {
      expect(url.searchParams.get("since")).toBe(String(Date.UTC(2026, 10, 21) / 1000));
      expect(url.searchParams.get("until")).toBe(String(Date.UTC(2026, 11, 21) / 1000));
    }

    await getInsights({
      page_id: pageId,
      since: "2026-09-22",
      until: "2026-12-20",
    });

    const pageCalls = insightRequests.filter((u) => u.pathname === `/v27.0/${pageId}/insights`);
    expect(pageCalls).toHaveLength(1);
    expect(pageCalls[0]!.searchParams.get("since")).toBe(String(Date.UTC(2026, 8, 22) / 1000));
    expect(pageCalls[0]!.searchParams.get("until")).toBe(String(Date.UTC(2026, 11, 21) / 1000));
  });

  test("since after until, 2026-02-30, since without until, a range with a post_id, and metrics: [] are each refused with no Meta call", async () => {
    const { key, pageId, igUserId } = seedBusinessAndKey();
    let metaCalls = 0;

    mockFetch(async () => {
      metaCalls += 1;
      return Response.json({ data: [] });
    });

    const invalidCases: Array<Record<string, unknown>> = [
      { page_id: pageId, since: "2026-12-21", until: "2026-12-20" },
      { page_id: pageId, since: "2026-02-30", until: "2026-03-01" },
      { page_id: pageId, since: "2026-12-01" },
      { page_id: pageId, until: "2026-12-20" },
      { page_id: pageId, post_id: `${pageId}_987`, since: "2026-12-01", until: "2026-12-20" },
      { instagram_account_id: igUserId, post_id: "1790123456", since: "2026-12-01" },
      { page_id: pageId, metrics: [] },
    ];

    for (const args of invalidCases) {
      await expect(getInsights(args)).rejects.toThrow(ToolError);
      const mcpResult = await callGetInsightsViaMcp(key, args);
      expect(mcpResult.isError).toBe(true);
    }

    const bothIds = await callGetInsightsViaMcp(key, {
      page_id: pageId,
      instagram_account_id: igUserId,
    });
    expect(bothIds.isError).toBe(true);
    expect(bothIds.text).toBe("Give exactly one of page_id and instagram_account_id");

    const neitherId = await callGetInsightsViaMcp(key, {});
    expect(neitherId.isError).toBe(true);
    expect(neitherId.text).toBe("Give exactly one of page_id and instagram_account_id");

    expect(metaCalls).toBe(0);
  });

  test("an Instagram account with default metrics makes one time_series call for follower_count and one total_value call for the other five, and a given list [reach, follower_count] is split the same way", async () => {
    const { pageId, igUserId, pageToken } = seedBusinessAndKey();
    const clock = { now: () => Date.parse("2026-12-21T00:00:00.000Z") };
    const insightRequests: URL[] = [];

    mockFetch(async (input) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [
            {
              id: pageId,
              name: "Irixsoft",
              access_token: pageToken,
              instagram_business_account: { id: igUserId, username: "irixsoft" },
            },
          ],
        });
      }
      if (url.pathname === `/v27.0/${igUserId}/insights`) {
        expect(url.searchParams.get("access_token")).toBe(pageToken);
        insightRequests.push(url);
        const requested = (url.searchParams.get("metric") ?? "").split(",");
        return Response.json({
          data: requested.map((name) => ({
            name,
            period: "day",
            metric_type: url.searchParams.get("metric_type"),
          })),
        });
      }
      throw new Error(`Unexpected URL: ${url.toString()}`);
    });

    const defaultResult = await getInsights({ instagram_account_id: igUserId }, clock);
    expect(insightRequests).toHaveLength(2);
    const defaultTimeSeries = insightRequests.find(
      (u) => u.searchParams.get("metric_type") === "time_series",
    );
    const defaultTotalValue = insightRequests.find(
      (u) => u.searchParams.get("metric_type") === "total_value",
    );
    expect(defaultTimeSeries?.searchParams.get("metric")).toBe("follower_count");
    expect(defaultTimeSeries?.searchParams.get("period")).toBe("day");
    expect(defaultTotalValue?.searchParams.get("metric")).toBe(
      "reach,views,profile_views,accounts_engaged,total_interactions",
    );
    expect(defaultTotalValue?.searchParams.get("period")).toBe("day");
    expect(Object.keys(defaultResult).sort()).toEqual([
      "accounts_engaged",
      "follower_count",
      "profile_views",
      "reach",
      "total_interactions",
      "views",
    ]);

    insightRequests.length = 0;
    const customSplitResult = await getInsights(
      { instagram_account_id: igUserId, metrics: ["reach", "follower_count"] },
      clock,
    );
    expect(insightRequests).toHaveLength(2);
    const customTimeSeries = insightRequests.find(
      (u) => u.searchParams.get("metric_type") === "time_series",
    );
    const customTotalValue = insightRequests.find(
      (u) => u.searchParams.get("metric_type") === "total_value",
    );
    expect(customTimeSeries?.searchParams.get("metric")).toBe("follower_count");
    expect(customTotalValue?.searchParams.get("metric")).toBe("reach");
    expect(Object.keys(customSplitResult).sort()).toEqual(["follower_count", "reach"]);

    insightRequests.length = 0;
    await getInsights({ instagram_account_id: igUserId, metrics: ["follower_count"] }, clock);
    expect(insightRequests).toHaveLength(1);
    expect(insightRequests[0]!.searchParams.get("metric_type")).toBe("time_series");

    insightRequests.length = 0;
    await getInsights({ instagram_account_id: igUserId, metrics: ["reach", "views"] }, clock);
    expect(insightRequests).toHaveLength(1);
    expect(insightRequests[0]!.searchParams.get("metric_type")).toBe("total_value");
  });

  test("an Instagram post whose media_product_type is STORY requests reach,views,total_interactions, while one that is REELS requests the feed post or reel defaults", async () => {
    const { pageId, igUserId, pageToken } = seedBusinessAndKey();
    const requests: URL[] = [];

    mockFetch(async (input) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      requests.push(url);

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [
            {
              id: pageId,
              name: "Irixsoft",
              access_token: pageToken,
              instagram_business_account: { id: igUserId, username: "irixsoft" },
            },
          ],
        });
      }

      if (url.pathname === "/v27.0/story_media_1") {
        expect(url.searchParams.get("fields")).toBe("media_product_type");
        expect(url.searchParams.get("access_token")).toBe(pageToken);
        return Response.json({ id: "story_media_1", media_product_type: "STORY" });
      }

      if (url.pathname === "/v27.0/reel_media_2") {
        expect(url.searchParams.get("fields")).toBe("media_product_type");
        expect(url.searchParams.get("access_token")).toBe(pageToken);
        return Response.json({ id: "reel_media_2", media_product_type: "REELS" });
      }

      if (url.pathname === "/v27.0/story_media_1/insights") {
        return Response.json({
          data: [
            { name: "reach", values: [{ value: 120 }] },
            { name: "views", values: [{ value: 180 }] },
            { name: "total_interactions", values: [{ value: 14 }] },
          ],
        });
      }

      if (url.pathname === "/v27.0/reel_media_2/insights") {
        return Response.json({
          data: [
            { name: "reach", values: [{ value: 500 }] },
            { name: "views", values: [{ value: 900 }] },
            { name: "likes", values: [{ value: 40 }] },
            { name: "comments", values: [{ value: 5 }] },
            { name: "saved", values: [{ value: 12 }] },
            { name: "shares", values: [{ value: 8 }] },
            { name: "total_interactions", values: [{ value: 65 }] },
          ],
        });
      }

      throw new Error(`Unexpected URL: ${url.toString()}`);
    });

    await getInsights({ instagram_account_id: igUserId, post_id: "story_media_1" });
    const storyInsightsCall = requests.find((u) => u.pathname === "/v27.0/story_media_1/insights");
    expect(storyInsightsCall?.searchParams.get("metric")).toBe("reach,views,total_interactions");
    expect(storyInsightsCall?.searchParams.get("since")).toBeNull();
    expect(storyInsightsCall?.searchParams.get("until")).toBeNull();

    await getInsights({ instagram_account_id: igUserId, post_id: "reel_media_2" });
    const reelInsightsCall = requests.find((u) => u.pathname === "/v27.0/reel_media_2/insights");
    expect(reelInsightsCall?.searchParams.get("metric")).toBe(
      "reach,views,likes,comments,saved,shares,total_interactions",
    );
    expect(reelInsightsCall?.searchParams.get("since")).toBeNull();
    expect(reelInsightsCall?.searchParams.get("until")).toBeNull();

    requests.length = 0;
    await getInsights({
      instagram_account_id: igUserId,
      post_id: "reel_media_2",
      metrics: ["reach", "likes"],
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]!.pathname).toBe("/v27.0/reel_media_2/insights");
    expect(requests[0]!.searchParams.get("metric")).toBe("reach,likes");
  });

  test("Meta's data array comes back as one object keyed by each item's name, holding that item unchanged", async () => {
    const { key, pageId, igUserId, pageToken } = seedBusinessAndKey();

    const pageMetricItems = [
      {
        name: "page_media_view",
        period: "day",
        values: [
          { value: 101, end_time: "2026-12-20T08:00:00+0000" },
          { value: 205, end_time: "2026-12-21T08:00:00+0000" },
        ],
        title: "Daily Page Media Views",
        id: `${pageId}/insights/page_media_view/day`,
      },
      {
        name: "page_post_engagements",
        period: "day",
        values: [{ value: 42, end_time: "2026-12-20T08:00:00+0000" }],
        title: "Daily Page Post Engagements",
      },
      {
        name: "page_follows",
        period: "day",
        values: [{ value: 1200, end_time: "2026-12-20T08:00:00+0000" }],
      },
      {
        name: "page_video_views",
        period: "day",
        values: [{ value: 88, end_time: "2026-12-20T08:00:00+0000" }],
      },
    ];

    const fbPostMetricItems = [
      {
        name: "post_media_view",
        period: "lifetime",
        values: [{ value: 333 }],
      },
      {
        name: "post_clicks",
        period: "lifetime",
        values: [{ value: 19 }],
      },
      {
        name: "post_reactions_by_type_total",
        period: "lifetime",
        values: [{ value: { like: 11, love: 3 } }],
      },
    ];

    const igFollowerItem = {
      name: "follower_count",
      period: "day",
      values: [{ value: 7, end_time: "2026-12-20T08:00:00+0000" }],
      title: "Follower Count",
    };

    const igTotalItems = [
      { name: "reach", period: "day", total_value: { value: 640 } },
      { name: "views", period: "day", total_value: { value: 1120 } },
      { name: "profile_views", period: "day", total_value: { value: 85 } },
      { name: "accounts_engaged", period: "day", total_value: { value: 52 } },
      { name: "total_interactions", period: "day", total_value: { value: 79 } },
    ];

    mockFetch(async (input) => {
      const url = new URL(typeof input === "string" ? input : input.toString());

      if (url.pathname === "/v27.0/me/accounts") {
        return Response.json({
          data: [
            {
              id: pageId,
              name: "Irixsoft",
              access_token: pageToken,
              instagram_business_account: { id: igUserId, username: "irixsoft" },
            },
          ],
        });
      }

      if (url.pathname === `/v27.0/${pageId}/insights`) {
        expect(url.searchParams.get("metric")).toBe(
          "page_media_view,page_post_engagements,page_follows,page_video_views",
        );
        return Response.json({ data: pageMetricItems, paging: { next: "ignored" } });
      }

      if (url.pathname === `/v27.0/${pageId}_555/insights`) {
        expect(url.searchParams.get("metric")).toBe(
          "post_media_view,post_clicks,post_reactions_by_type_total",
        );
        return Response.json({ data: fbPostMetricItems });
      }

      if (url.pathname === `/v27.0/${igUserId}/insights`) {
        if (url.searchParams.get("metric_type") === "time_series") {
          return Response.json({ data: [igFollowerItem] });
        }
        return Response.json({ data: igTotalItems });
      }

      throw new Error(`Unexpected URL: ${url.toString()}`);
    });

    const pageMcp = await callGetInsightsViaMcp(key, { page_id: pageId });
    expect(pageMcp.isError).toBeUndefined();
    expect(JSON.parse(pageMcp.text)).toEqual({
      page_media_view: pageMetricItems[0],
      page_post_engagements: pageMetricItems[1],
      page_follows: pageMetricItems[2],
      page_video_views: pageMetricItems[3],
    });

    const fbPostMcp = await callGetInsightsViaMcp(key, {
      page_id: pageId,
      post_id: `${pageId}_555`,
    });
    expect(fbPostMcp.isError).toBeUndefined();
    expect(JSON.parse(fbPostMcp.text)).toEqual({
      post_media_view: fbPostMetricItems[0],
      post_clicks: fbPostMetricItems[1],
      post_reactions_by_type_total: fbPostMetricItems[2],
    });

    const igMcp = await callGetInsightsViaMcp(key, { instagram_account_id: igUserId });
    expect(igMcp.isError).toBeUndefined();
    expect(JSON.parse(igMcp.text)).toEqual({
      follower_count: igFollowerItem,
      reach: igTotalItems[0],
      views: igTotalItems[1],
      profile_views: igTotalItems[2],
      accounts_engaged: igTotalItems[3],
      total_interactions: igTotalItems[4],
    });
  });
});
