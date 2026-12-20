# Plan 07: Add business

**Release:** 0.1.0
**Phase:** 2
**Depends on:** Plan 05
**Covers:** R-021, R-121, R-122, R-123, R-124, R-125, R-126, R-127, R-128, R-307, R-317, R-400
**Reads:** spec/data.md, spec/functions/access.md, spec/interfaces.md, spec/quality.md
**Goal:** The owner adds a business with a name and a system user token. The token is checked with Meta and saved encrypted, and the dialog shows what Meta found.

## Shared names
- **Uses:** `db`, `businesses`, `sha256Hex` — from Plan 01; `withApi`, `api` — from Plan 04; `encryptToken`, `checkToken(token: string): Promise<TokenStatus>`, `TokenStatus`, `MetaPage`, `src/api/businesses.ts`, `web/src/screens/Businesses.tsx` — from Plan 05; `Dialog`, `Button`, `Banner`, `Mono` — from Plan 01
- **Provides:** `checkBusinessName(name: string, exceptId?: number): "invalid" | "duplicate" | null` and `findBusinessByTokenHash(hash: string): { id: number; name: string } | undefined` from `src/businesses/rules.ts`. Used by Plan 15.

## Tasks

### Task 1: Add route (R-121 to R-128, R-021)
`POST /api/businesses` with `{"name", "token"}`. Checks run in this order and stop at the first failure:
1. Name: `checkBusinessName` gives `invalid` when the name is empty or longer than 60 characters, and `duplicate` when it matches a saved name ignoring case. Answer HTTP 400 `{"error":"invalid_name"}` or `{"error":"duplicate_name"}`. The dialog fills `<name>` with the name as typed. An empty token also answers `{"error":"invalid_name"}`, because the dialog shows one message for both.
2. Duplicate token: compare `sha256Hex(token)` with every saved `tokenHash`. On a match, answer 409 `{"error":"duplicate_token","name":<that business's name>}` without calling Meta.
3. Meta: `checkToken(token)`. On `rejected`, answer 422 `{"error":"meta_rejected","message":<Meta's message>}`. On `unreachable`, answer 502 `{"error":"unreachable"}`. Save nothing in either case.
4. Save the business: `tokenCiphertext` = `encryptToken(token)`, `tokenHash`, `tokenEnding` = the last 4 characters, `createdAt` = now, and `shieldColour` from the row's own `id` at position `(id - 1) mod 5`. Insert the row, then set the colour from its id in the same transaction. Answer 201 `{ id, name, pages: [{ name, instagram_username }] }`. A token that reaches no Page is still saved.

**Exact values:**
- R-121: "require a `name` of 1 to 60 characters that matches no saved business's `name` ignoring case"
- R-124: "refuse to save the business and show "This token is already saved as `<name>`""
- R-126: "save the business (R-013) with the token encrypted with AES-256-GCM using `TOKEN_KEY` (R-021), `token hash` as its SHA-256 hash, `token ending` as its last 4 characters, and `shield colour` set per R-128"
- R-127: "If Meta rejects the token when adding a business, then the system shall save nothing and show Meta's error; if Meta cannot be reached or the check exceeds 10 seconds, then the system shall save nothing and show "Could not reach Meta"."
- R-128: "`#2A4B9B` (azure), `#2F7D55` (vert), `#6B3F8F` (purpure), `#A35A1F` (tenné), and `#1C1F26` (sable)"; example: "the business with id 7 gets the colour at position `(7 - 1) mod 5 = 1`, counting from 0: vert `#2F7D55`."

**Tests:**
- R-121, R-122: a 60-character name is accepted, while an empty name, a 61-character name, and `IRIXSOFT` when `Irixsoft` is saved are refused, with no Meta call and no row
- R-123, R-124: a token already saved under `Irixsoft` is refused with `duplicate_token` and name `Irixsoft`, and Meta is never called
- R-127: when Meta rejects or does not answer (fetch mocked), nothing is saved and the answer is `meta_rejected` with Meta's message or `unreachable`
- R-126: an accepted token reaching no Page is saved, its stored ciphertext decrypts to the token, `tokenHash` is its SHA-256, and `tokenEnding` is its last 4 characters
- R-128: the business with id 7 gets `#2F7D55`, and after the newest business is deleted the next one added gets a new id and the colour for that id, not the deleted one's

**Done when:** the tests pass with Meta mocked.

### Task 2: Add business dialog (R-307, R-317)
`Add business` on Businesses (both the top-right button and the one in the empty state) opens the dialog in `web/src/screens/AddBusinessDialog.tsx`. Check the empty-field rule in the browser before calling the server. After a successful save, the dialog stays open with the acceptance banner, `Check and save` and `Cancel` give way to one primary `Done`, and the Businesses list reloads. `Done` closes the dialog. Use `transcript/ui-draft.html` (add-business dialog), recoloured to R-300, as the visual reference.

**Exact values:**
- R-307 shows: "heading `Add business`, field `Name` (1 to 60 characters, unique ignoring case), field `System user token` (IBM Plex Mono input) with hint `Business settings › Users › System users › Generate token.`, buttons `Cancel` and primary `Check and save`"
- R-307 Meta rejection: "`#B3322F` error banner `Meta rejected this token: <Meta's message>. Generate a new one and paste it again.`"
- R-307 duplicate token: "`This token is already saved as <name>`"
- R-307 duplicate name: "`A business named <name> already exists.`"
- R-307 acceptance: "`#2F7D55` banner `Token works. Found <n> Page(s): <Page names and Instagram accounts>.`", or "`Token works. No Pages found for this token.` when Meta reports no Page"
- R-317: "lists each Page Meta found as its name followed by `(Instagram @<username>)` when linked or `(No Instagram linked)` when not, separated by commas." Example: "`Token works. Found 2 Page(s): Irixsoft (Instagram @irixsoft), KampusOne (No Instagram linked).`"
- R-307 empty: "if `Name` is empty or longer than 60 characters, or `System user token` is empty, refuses saving and shows `Enter a business name (up to 60 characters) and a system user token.`"
- R-307 unreachable: "saves nothing, keeps the dialog open and shows `Could not reach Meta`"

**Tests:**
- R-317: the banner text for Pages `Irixsoft` (Instagram `irixsoft`) and `KampusOne` (none) is exactly `Token works. Found 2 Page(s): Irixsoft (Instagram @irixsoft), KampusOne (No Instagram linked).`, and for no Pages it is `Token works. No Pages found for this token.`

**Done when:** the test passes, and in the browser each outcome shows its banner.

## Verification
- `bun test`, `bun run typecheck` and `bun run build` pass.
- In the browser: add "Irixsoft" with its real system user token. The green banner lists its Pages, `Done` closes the dialog, and the row appears with its shield and "Token works · ends xxxx". Add the same token again under another name: "This token is already saved as Irixsoft". Add "irixsoft" with any token: "A business named irixsoft already exists." Paste a nonsense token: the red "Meta rejected this token: …" banner, and nothing is saved.
