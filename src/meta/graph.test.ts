import { afterEach, describe, expect, test } from "bun:test";
import { fetchAccounts } from "./accounts";
import { GraphError, graph } from "./graph";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

function mockFetch(fn: (input: string | URL | Request, init?: RequestInit) => Promise<Response>) {
  globalThis.fetch = fn as typeof fetch;
}

describe("graph", () => {
  test("turns a Meta error body into a meta GraphError with message, code and subcode unchanged and turns a timed-out call into an unreachable GraphError", async () => {
    mockFetch(async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input.toString());
      expect(url.origin + url.pathname).toBe("https://graph.facebook.com/v27.0/me/accounts");
      expect(url.searchParams.get("access_token")).toBe("tok_bad");
      expect(init?.method).toBe("GET");

      return new Response(
        JSON.stringify({
          error: {
            message: "Error validating access token: Session has expired.",
            code: 190,
            error_subcode: 463,
          },
        }),
        { status: 400, headers: { "Content-Type": "application/json" } },
      );
    });

    let caughtMeta: unknown;
    try {
      await graph("tok_bad", "me/accounts", { timeoutMs: 1_000 });
    } catch (error) {
      caughtMeta = error;
    }

    expect(caughtMeta).toBeInstanceOf(GraphError);
    const metaError = caughtMeta as GraphError;
    expect(metaError.kind).toBe("meta");
    expect(metaError.message).toBe("Error validating access token: Session has expired.");
    expect(metaError.code).toBe(190);
    expect(metaError.subcode).toBe(463);

    mockFetch((_input, init) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          reject(init.signal?.reason ?? new DOMException("Timed out", "TimeoutError"));
        });
      });
    });

    let caughtTimeout: unknown;
    try {
      await graph("tok_slow", "me/accounts", { timeoutMs: 50 });
    } catch (error) {
      caughtTimeout = error;
    }

    expect(caughtTimeout).toBeInstanceOf(GraphError);
    expect((caughtTimeout as GraphError).kind).toBe("unreachable");
  });

  test("refuses a path that resolves outside graph.facebook.com/v27.0 without sending the token", async () => {
    let calls = 0;
    mockFetch(async () => {
      calls += 1;
      return Response.json({});
    });

    for (const path of ["https://attacker.example/collect", "../v20.0/me"]) {
      await expect(graph("tok_secret", path, { timeoutMs: 1_000 })).rejects.toThrow();
    }
    expect(calls).toBe(0);
  });
});

describe("fetchAccounts", () => {
  test("follows paging.next and returns the Pages of every page of results", async () => {
    const requestedUrls: string[] = [];

    mockFetch(async (input) => {
      const urlString = typeof input === "string" ? input : input.toString();
      requestedUrls.push(urlString);

      if (requestedUrls.length === 1) {
        const url = new URL(urlString);
        expect(url.origin + url.pathname).toBe("https://graph.facebook.com/v27.0/me/accounts");
        expect(url.searchParams.get("access_token")).toBe("tok_pages");
        expect(url.searchParams.get("fields")).toBe(
          "id,name,access_token,instagram_business_account{id,username}",
        );

        return Response.json({
          data: [
            {
              id: "101",
              name: "Irixsoft",
              access_token: "page_tok_101",
              instagram_business_account: { id: "ig_101", username: "irixsoft" },
            },
          ],
          paging: {
            next: "https://graph.facebook.com/v27.0/me/accounts?access_token=tok_pages&after=cursor_2",
          },
        });
      }

      expect(urlString).toBe(
        "https://graph.facebook.com/v27.0/me/accounts?access_token=tok_pages&after=cursor_2",
      );

      return Response.json({
        data: [
          {
            id: "102",
            name: "KampusOne",
            access_token: "page_tok_102",
          },
        ],
      });
    });

    const pages = await fetchAccounts("tok_pages", 1_000);
    expect(requestedUrls).toHaveLength(2);
    expect(pages).toEqual([
      {
        id: "101",
        name: "Irixsoft",
        access_token: "page_tok_101",
        instagram_business_account: { id: "ig_101", username: "irixsoft" },
      },
      {
        id: "102",
        name: "KampusOne",
        access_token: "page_tok_102",
      },
    ]);
  });
});
