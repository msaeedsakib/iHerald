import { describe, expect, test } from "bun:test";
import { GraphError } from "../meta/graph";
import { ToolError, toolHandler } from "./result";

describe("toolHandler", () => {
  test('returns the JSON text of a successful result, and turns a ToolError("x") into a tool error x, a Meta GraphError (code 190, subcode 463) into a tool error carrying its message, 190 and 463, and an unreachable GraphError into Could not reach Meta', async () => {
    const okHandler = toolHandler(async (args: { page_id: string }) => ({
      page_id: args.page_id,
      ok: true,
    }));
    const okResult = await okHandler({ page_id: "102938475610293" });
    expect(okResult.isError).toBeUndefined();
    expect(okResult.content).toEqual([
      { type: "text", text: JSON.stringify({ page_id: "102938475610293", ok: true }) },
    ]);

    const toolErrHandler = toolHandler(async () => {
      throw new ToolError("x");
    });
    const toolErrResult = await toolErrHandler({});
    expect(toolErrResult.isError).toBe(true);
    expect(toolErrResult.content).toEqual([{ type: "text", text: "x" }]);

    const metaErrHandler = toolHandler(async () => {
      throw new GraphError("meta", "Error validating access token: Session has expired.", {
        code: 190,
        subcode: 463,
      });
    });
    const metaErrResult = await metaErrHandler({});
    expect(metaErrResult.isError).toBe(true);
    expect(metaErrResult.content).toHaveLength(1);
    const metaContent = metaErrResult.content[0];
    expect(metaContent?.type).toBe("text");
    expect(JSON.parse(metaContent?.type === "text" ? metaContent.text : "")).toEqual({
      message: "Error validating access token: Session has expired.",
      code: 190,
      error_subcode: 463,
    });

    const unreachableHandler = toolHandler(async () => {
      throw new GraphError("unreachable", "Could not reach Meta");
    });
    const unreachableResult = await unreachableHandler({});
    expect(unreachableResult.isError).toBe(true);
    expect(unreachableResult.content).toEqual([
      { type: "text", text: "Could not reach Meta" },
    ]);
  });
});
