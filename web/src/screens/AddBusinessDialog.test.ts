import { describe, expect, test } from "bun:test";
import { formatAddBusinessBanner } from "./AddBusinessDialog";

describe("formatAddBusinessBanner", () => {
  test("formats the acceptance banner for linked and unlinked Pages and for no Pages", () => {
    expect(
      formatAddBusinessBanner([
        { name: "Irixsoft", instagram_username: "irixsoft" },
        { name: "KampusOne", instagram_username: null },
      ]),
    ).toBe(
      "Token works. Found 2 Page(s): Irixsoft (Instagram @irixsoft), KampusOne (No Instagram linked).",
    );

    expect(formatAddBusinessBanner([])).toBe("Token works. No Pages found for this token.");
  });
});
