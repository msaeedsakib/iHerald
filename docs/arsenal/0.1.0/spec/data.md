# Data

iHerald stores six records in SQLite (A-04). Pages, Instagram accounts, posts, comments and insights are never stored: they are read from Meta when needed (D-01).

- **R-010** A passkey holds these fields. (D-21, D-23, A-06)

| Field | Meaning | Filled by | Required | Values | Example | From |
|-------|---------|-----------|----------|--------|---------|------|
| credential id | the id the browser gave the passkey | the software, from the browser | yes | bytes, unique | `kq3…` (base64url) | D-21 |
| public key | the key that checks a sign-in | the software, from the browser | yes | bytes | COSE public key | A-06 |
| sign count | the counter the browser last reported | the software | yes | whole number, 0 or more | 0 | A-06 |
| transports | how the browser reaches the passkey | the software, from the browser | no | list of `internal`, `hybrid`, `usb`, `nfc`, `ble` | `internal` | A-06 |
| created at | when it was registered | the software | yes | date and time, UTC | 2026-12-20 19:42 | D-23 |

- **R-011** A passkey link holds these fields. (D-22, A-41)

| Field | Meaning | Filled by | Required | Values | Example | From |
|-------|---------|-----------|----------|--------|---------|------|
| token hash | SHA-256 of the token in the link | the software | yes | 64 hex characters, unique | `9f2c…` | A-41 |
| created at | when `bun run passkey-link` made it | the software | yes | date and time, UTC | 2026-12-20 19:42 | D-22 |
| expires at | created at plus 15 minutes | the software | yes | date and time, UTC | 2026-12-20 19:57 | D-22 |
| used at | when a passkey was registered with it; empty while unused | the software | no | date and time, UTC | 2026-12-20 19:45 | D-22 |

- **R-012** A session (one browser's sign-in) holds these fields. (D-24, A-17, A-41)

| Field | Meaning | Filled by | Required | Values | Example | From |
|-------|---------|-----------|----------|--------|---------|------|
| token hash | SHA-256 of the token in the session cookie | the software | yes | 64 hex characters, unique | `41ab…` | A-41 |
| created at | when the owner signed in | the software | yes | date and time, UTC | 2026-12-20 19:45 | D-24 |
| expires at | created at plus 30 days | the software | yes | date and time, UTC | 2027-01-19 19:45 | A-17 |

- **R-013** A business holds these fields. (D-25, D-27, A-07, A-18, A-19, A-51, A-58)

| Field | Meaning | Filled by | Required | Values | Example | From |
|-------|---------|-----------|----------|--------|---------|------|
| id | the business's own id inside iHerald | the software | yes | whole number, unique | 1 | D-25 |
| name | what the owner calls the business | owner | yes | 1 to 60 characters, unique ignoring case | Irixsoft | A-18 |
| token | the Meta system user token, encrypted | owner, encrypted by the software | yes | AES-256-GCM ciphertext | (not shown) | A-07 |
| token hash | SHA-256 of the token, to spot the same token saved twice | the software | yes | 64 hex characters, unique | `c07d…` | A-51 |
| token ending | the token's last 4 characters, shown on the dashboard | the software | yes | 4 characters | a91F | D-27 |
| shield colour | the colour of the business's shield, at position `(id - 1) mod 5` | the software | yes | one of #2A4B9B, #2F7D55, #6B3F8F, #A35A1F, #1C1F26 | #2A4B9B | A-19, A-58 |
| created at | when it was added; sets the list order | the software | yes | date and time, UTC | 2026-12-20 19:50 | A-48 |

- **R-014** An access key holds these fields. (D-31, A-41, A-46, A-47, A-59)

| Field | Meaning | Filled by | Required | Values | Example | From |
|-------|---------|-----------|----------|--------|---------|------|
| id | the key's own id inside iHerald | the software | yes | whole number, unique | 1 | D-31 |
| name | what the owner calls the key | owner | yes | 1 to 60 characters, not unique | Claude Code on MacBook | A-47 |
| key hash | SHA-256 of the key | the software | yes | 64 hex characters, unique | `77e1…` | A-41 |
| created at | when it was created; sets the list order | the software | yes | date and time, UTC | 2026-12-20 20:01 | D-31, A-59 |
| last used at | the last MCP request made with it, to the minute; empty until first use | the software | no | date and time, UTC | 2026-12-20 20:05 | A-46 |

- **R-015** An upload holds these fields. (D-37, D-38, D-39, D-42, D-43, A-37, A-38, A-41, A-69)

| Field | Meaning | Filled by | Required | Values | Example | From |
|-------|---------|-----------|----------|--------|---------|------|
| media id | the upload's public random id | the software | yes | 22 base62 characters, unique | `4kQ9sV2mXr7Lp0bTz8NcYw` | A-41 |
| upload token hash | SHA-256 of the token in the upload URL | the software | yes | 64 hex characters, unique | `e5b0…` | A-41 |
| file name | the name the agent gave, shown back to it only | agent | yes | 1 to 255 characters | launch-poster.png | A-38 |
| type | the declared file type | agent | yes | `image/jpeg`, `image/png`, `image/webp`, `video/mp4`, `video/quicktime` | image/png | D-38 |
| extension | the public file's extension, from the type | the software | yes | `jpg`, `png`, `webp`, `mp4`, `mov` | png | A-38 |
| link expires at | created at plus 15 minutes | the software | yes | date and time, UTC | 2026-12-20 20:25 | D-37 |
| size | the received file's size in bytes; empty until the file arrives | the software | no | 1 to 314572800 | 2483112 | D-39 |
| received at | when the file arrived; empty until then | the software | no | date and time, UTC | 2026-12-20 20:12 | D-43 |
| has JPEG copy | whether a JPEG copy was made from a PNG or WebP | the software | yes | yes, no | no | A-37 |
| created at | when `create_upload` was called | the software | yes | date and time, UTC | 2026-12-20 20:10 | D-37 |

The file itself lives in the state directory as `<media id>.<extension>`, and a JPEG copy as `<media id>.jpg` (A-09, A-37).

- **R-016** No stored record points at another: sessions, businesses, access keys and uploads stand alone, and every access key can use every business. (D-32)
- **R-017** These must be unique: a passkey's credential id, a business's name ignoring case, a business's token hash, every token hash and key hash, an upload's media id. (A-18, A-41, A-51)
- **R-018** Removing a business deletes its row and its encrypted token and drops the whole in-memory Page cache for every business (discarding any `me/accounts` answer requested before the drop); nothing else is removed, nothing at Meta changes, and any tool call already running finishes with the token it resolved. (D-29, A-21, A-28, A-79)
- **R-019** Removing an upload deletes its row, its file and its JPEG copy. (D-43, A-37)
- **R-020** Pages, Instagram accounts, posts, comments and insights are read from Meta and never stored, except the 5-minute memory cache of each business's Pages, Page tokens and linked Instagram accounts (which `list_accounts` always refreshes live, and which is dropped as a whole when a token is replaced or a business is removed). (D-01, A-28, A-79, A-80)
- **R-021** A Meta token is stored only encrypted with `TOKEN_KEY`; an access key, upload token, passkey link token and session token are stored only as hashes. (A-07, A-41, A-45)
