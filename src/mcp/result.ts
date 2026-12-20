import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { GraphError } from "../meta/graph";

export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolError";
  }
}

function errorResult(text: string): CallToolResult {
  return {
    content: [{ type: "text", text }],
    isError: true,
  };
}

export function toolHandler<A = unknown>(
  fn: (args: A) => Promise<unknown>,
): (args: A) => Promise<CallToolResult> {
  return async (args: A): Promise<CallToolResult> => {
    try {
      const result = await fn(args);
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
      };
    } catch (error) {
      if (error instanceof ToolError) {
        return errorResult(error.message);
      }
      if (error instanceof GraphError) {
        if (error.kind === "meta") {
          const payload: { message: string; code?: number; error_subcode?: number } = {
            message: error.message,
          };
          if (error.code !== undefined) {
            payload.code = error.code;
          }
          if (error.subcode !== undefined) {
            payload.error_subcode = error.subcode;
          }
          return errorResult(JSON.stringify(payload));
        }
        return errorResult("Could not reach Meta");
      }
      throw error;
    }
  };
}
