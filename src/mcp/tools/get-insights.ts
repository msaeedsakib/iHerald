import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GraphError, graph, TOOL_TIMEOUT_MS } from "../../meta/graph";
import { accountTarget, resolveAccount } from "../../meta/page-cache";
import { ToolError, toolHandler } from "../result";

const MS_PER_DAY = 86_400_000;
const DEFAULT_RANGE_DAYS = 28;
const PAGE_MAX_RANGE_DAYS = 90;
const INSTAGRAM_MAX_RANGE_DAYS = 30;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const PAGE_DEFAULT_METRICS = [
  "page_media_view",
  "page_post_engagements",
  "page_follows",
  "page_video_views",
] as const;

const INSTAGRAM_ACCOUNT_DEFAULT_METRICS = [
  "reach",
  "views",
  "follower_count",
  "profile_views",
  "accounts_engaged",
  "total_interactions",
] as const;

const FB_POST_DEFAULT_METRICS = [
  "post_media_view",
  "post_clicks",
  "post_reactions_by_type_total",
] as const;

const INSTAGRAM_FEED_OR_REEL_DEFAULT_METRICS = [
  "reach",
  "views",
  "likes",
  "comments",
  "saved",
  "shares",
  "total_interactions",
] as const;

const INSTAGRAM_STORY_DEFAULT_METRICS = ["reach", "views", "total_interactions"] as const;

export type GetInsightsArgs = {
  page_id?: string;
  instagram_account_id?: string;
  post_id?: string;
  metrics?: string[];
  since?: string;
  until?: string;
};

export type GetInsightsOptions = {
  now?: () => number;
};

export type InsightsUnixRange = {
  since: number;
  until: number;
};

export type GetInsightsResult = Record<string, Record<string, unknown>>;

type MetaInsightsResponse = {
  data?: unknown;
};

type MetaMediaProductTypeResponse = {
  media_product_type?: unknown;
};

function parseUtcDayMs(value: string, fieldName: "since" | "until"): number {
  const match = DATE_RE.exec(value);
  if (!match) {
    throw new ToolError(`${fieldName} must be a valid YYYY-MM-DD date`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const ms = Date.UTC(year, month - 1, day);
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new ToolError(`${fieldName} must be a valid YYYY-MM-DD date`);
  }
  return ms;
}

export function resolveInsightsRange(input: {
  targetKind: "page" | "instagram";
  hasPostId: boolean;
  since?: string;
  until?: string;
  now?: () => number;
}): InsightsUnixRange | null {
  const hasSince = input.since !== undefined;
  const hasUntil = input.until !== undefined;

  if (input.hasPostId) {
    if (hasSince || hasUntil) {
      throw new ToolError("since and until cannot be used with post_id");
    }
    return null;
  }

  if (hasSince !== hasUntil) {
    throw new ToolError("Provide both since and until, or omit both");
  }

  if (hasSince && hasUntil) {
    const sinceMs = parseUtcDayMs(input.since!, "since");
    const untilMs = parseUtcDayMs(input.until!, "until");
    if (sinceMs > untilMs) {
      throw new ToolError("since must not be after until");
    }
    const spanDays = (untilMs - sinceMs) / MS_PER_DAY + 1;
    const maxDays =
      input.targetKind === "page" ? PAGE_MAX_RANGE_DAYS : INSTAGRAM_MAX_RANGE_DAYS;
    if (spanDays > maxDays) {
      throw new ToolError(
        input.targetKind === "page"
          ? "Date range for a Page cannot exceed 90 days"
          : "Date range for an Instagram account cannot exceed 30 days",
      );
    }
    return {
      since: sinceMs / 1000,
      until: (untilMs + MS_PER_DAY) / 1000,
    };
  }

  const nowMs = (input.now ?? Date.now)();
  const nowDate = new Date(nowMs);
  const todayUtcMs = Date.UTC(
    nowDate.getUTCFullYear(),
    nowDate.getUTCMonth(),
    nowDate.getUTCDate(),
  );

  return {
    since: (todayUtcMs - DEFAULT_RANGE_DAYS * MS_PER_DAY) / 1000,
    until: todayUtcMs / 1000,
  };
}

function parseInsightItems(payload: MetaInsightsResponse): Record<string, unknown>[] {
  if (!Array.isArray(payload.data)) {
    throw new GraphError("unreachable", "Could not reach Meta");
  }
  return payload.data.filter(
    (item): item is Record<string, unknown> => typeof item === "object" && item !== null,
  );
}

function keyInsightsByName(items: Record<string, unknown>[]): GetInsightsResult {
  const result: GetInsightsResult = {};
  for (const item of items) {
    if (typeof item.name === "string" && item.name.length > 0) {
      result[item.name] = item;
    }
  }
  return result;
}

export async function getInsights(
  args: GetInsightsArgs,
  options?: GetInsightsOptions,
): Promise<GetInsightsResult> {
  const target = accountTarget(args);

  let postId: string | undefined;
  if (args.post_id !== undefined) {
    const trimmed = args.post_id.trim();
    if (trimmed.length === 0) {
      throw new ToolError("post_id must not be empty");
    }
    postId = trimmed;
  }

  let requestedMetrics: readonly string[] | undefined;
  if (args.metrics !== undefined) {
    if (args.metrics.length === 0) {
      throw new ToolError("metrics must not be empty");
    }
    for (const metric of args.metrics) {
      if (metric.trim().length === 0) {
        throw new ToolError("metrics must contain non-empty metric names");
      }
    }
    requestedMetrics = args.metrics;
  }

  const range = resolveInsightsRange({
    targetKind: target.kind,
    hasPostId: postId !== undefined,
    since: args.since,
    until: args.until,
    now: options?.now,
  });

  const resolved = await resolveAccount(target, options);

  if (resolved.kind === "page") {
    if (postId !== undefined) {
      const metrics = requestedMetrics ?? FB_POST_DEFAULT_METRICS;
      const response = await graph<MetaInsightsResponse>(
        resolved.pageToken,
        `${encodeURIComponent(postId)}/insights`,
        {
          method: "GET",
          params: {
            metric: metrics.join(","),
          },
          timeoutMs: TOOL_TIMEOUT_MS,
        },
      );
      return keyInsightsByName(parseInsightItems(response));
    }

    const metrics = requestedMetrics ?? PAGE_DEFAULT_METRICS;
    const response = await graph<MetaInsightsResponse>(
      resolved.pageToken,
      `${encodeURIComponent(resolved.pageId)}/insights`,
      {
        method: "GET",
        params: {
          metric: metrics.join(","),
          period: "day",
          since: range!.since,
          until: range!.until,
        },
        timeoutMs: TOOL_TIMEOUT_MS,
      },
    );
    return keyInsightsByName(parseInsightItems(response));
  }

  if (postId !== undefined) {
    let metrics: readonly string[];
    if (requestedMetrics !== undefined) {
      metrics = requestedMetrics;
    } else {
      const media = await graph<MetaMediaProductTypeResponse>(
        resolved.pageToken,
        encodeURIComponent(postId),
        {
          method: "GET",
          params: {
            fields: "media_product_type",
          },
          timeoutMs: TOOL_TIMEOUT_MS,
        },
      );
      metrics =
        media.media_product_type === "STORY"
          ? INSTAGRAM_STORY_DEFAULT_METRICS
          : INSTAGRAM_FEED_OR_REEL_DEFAULT_METRICS;
    }

    const response = await graph<MetaInsightsResponse>(
      resolved.pageToken,
      `${encodeURIComponent(postId)}/insights`,
      {
        method: "GET",
        params: {
          metric: metrics.join(","),
        },
        timeoutMs: TOOL_TIMEOUT_MS,
      },
    );
    return keyInsightsByName(parseInsightItems(response));
  }

  const metrics = requestedMetrics ?? INSTAGRAM_ACCOUNT_DEFAULT_METRICS;
  const timeSeriesMetrics = metrics.filter((metric) => metric === "follower_count");
  const totalValueMetrics = metrics.filter((metric) => metric !== "follower_count");

  const requests: Promise<MetaInsightsResponse>[] = [];
  if (timeSeriesMetrics.length > 0) {
    requests.push(
      graph<MetaInsightsResponse>(
        resolved.pageToken,
        `${encodeURIComponent(resolved.igUserId)}/insights`,
        {
          method: "GET",
          params: {
            metric: timeSeriesMetrics.join(","),
            period: "day",
            metric_type: "time_series",
            since: range!.since,
            until: range!.until,
          },
          timeoutMs: TOOL_TIMEOUT_MS,
        },
      ),
    );
  }
  if (totalValueMetrics.length > 0) {
    requests.push(
      graph<MetaInsightsResponse>(
        resolved.pageToken,
        `${encodeURIComponent(resolved.igUserId)}/insights`,
        {
          method: "GET",
          params: {
            metric: totalValueMetrics.join(","),
            period: "day",
            metric_type: "total_value",
            since: range!.since,
            until: range!.until,
          },
          timeoutMs: TOOL_TIMEOUT_MS,
        },
      ),
    );
  }

  const responses = await Promise.all(requests);
  const items = responses.flatMap(parseInsightItems);
  return keyInsightsByName(items);
}

export function registerGetInsights(server: McpServer): void {
  server.registerTool(
    "get_insights",
    {
      description:
        "Read Meta insight numbers for a Facebook Page, an Instagram account, a Facebook post, or an Instagram post. Returns one JSON object keyed by metric name.",
      inputSchema: {
        page_id: z
          .string()
          .optional()
          .describe(
            "Target Meta Page id from list_accounts, or owning Page when post_id is a Facebook post. Give exactly one of page_id and instagram_account_id.",
          ),
        instagram_account_id: z
          .string()
          .optional()
          .describe(
            "Target Instagram user id from list_accounts, or owning account when post_id is an Instagram post. Give exactly one of page_id and instagram_account_id.",
          ),
        post_id: z
          .string()
          .optional()
          .describe(
            "Facebook post id or Instagram media id to inspect instead of the account itself. Returns lifetime totals and takes no date range.",
          ),
        metrics: z
          .array(z.string())
          .optional()
          .describe(
            "Non-empty list of Meta metric names to request. Omit to use the target's default metrics.",
          ),
        since: z
          .string()
          .optional()
          .describe(
            "First UTC day (YYYY-MM-DD) of the inclusive date range for a Page or Instagram account. Omit with until for the default 28 full UTC days before today. Not allowed with post_id.",
          ),
        until: z
          .string()
          .optional()
          .describe(
            "Last UTC day (YYYY-MM-DD) of the inclusive date range for a Page or Instagram account, up to 90 days for a Page or 30 days for an Instagram account. Not allowed with post_id.",
          ),
      },
    },
    toolHandler(async (args: GetInsightsArgs) => getInsights(args)),
  );
}
