import { type MetaPage, fetchAccounts } from "../meta/accounts";
import { DASHBOARD_TIMEOUT_MS, GraphError } from "../meta/graph";

export type TokenStatus =
  | { state: "ok"; pages: MetaPage[] }
  | { state: "rejected"; message: string }
  | { state: "unreachable" };

export async function checkToken(token: string): Promise<TokenStatus> {
  try {
    const pages = await fetchAccounts(token, DASHBOARD_TIMEOUT_MS);
    return { state: "ok", pages };
  } catch (error) {
    if (error instanceof GraphError) {
      if (error.kind === "meta") {
        return { state: "rejected", message: error.message };
      }
      return { state: "unreachable" };
    }
    throw error;
  }
}
