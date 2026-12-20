# Topic 3: Media uploads and hosting

## Draft

From evidence: the app hosts uploaded files on its own URL and hands that URL to Meta.

| # | Line | Source |
|---|------|--------|
| 1 | `create_upload` takes a file name and type and returns an upload URL that works once, for 15 minutes; the agent sends the file with an HTTP PUT (curl). | from you (upload through the MCP); 15 minutes and PUT assumed |
| 2 | Accepted files: JPEG, PNG and WebP images; MP4 and MOV video. | assumed |
| 3 | Largest file: 300 MB (Instagram's reel limit). | assumed |
| 4 | For Instagram, a PNG or WebP is converted to JPEG automatically (Instagram takes JPEG only). | assumed |
| 5 | No resizing or cropping. If Instagram rejects a ratio or size, Meta's error goes back to the agent as is. | assumed |
| 6 | Each file is public at `https://<subdomain>/media/<random id>.<ext>` so Meta can fetch it; the id is unguessable. | from you ("expose its own app URL and tell give it to Meta") |
| 7 | Uploaded files are deleted 7 days after upload. | assumed |
| 8 | Instead of uploading, an agent can pass any public image or video URL straight to the posting tools. | assumed |

## Corrections and Q&A

**On lines 1–8 (shown together with topic 4):** "all perfect"

## Decisions
- **D-37** `create_upload` takes a file name and type and returns an upload URL that works once, for 15 minutes; the agent sends the file with an HTTP PUT.
- **D-38** Accepted uploads: JPEG, PNG and WebP images; MP4 and MOV video.
- **D-39** Largest upload: 300 MB.
- **D-40** For Instagram, PNG and WebP images are converted to JPEG automatically.
- **D-41** No resizing or cropping; when Meta rejects a ratio or size, Meta's error is returned to the agent as is.
- **D-42** Each uploaded file is publicly served at `https://<subdomain>/media/<random id>.<ext>` with an unguessable id, and that URL is what Meta is given.
- **D-43** Uploaded files are deleted 7 days after upload.
- **D-44** Posting tools also accept any public image or video URL directly, without an upload.
