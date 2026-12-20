# iHerald MCP 0.1.0 — Plans

**Spec:** ../spec/index.md
**Mode:** inline

| Plan | Name | Phase | Wave | Depends on | Covers | Tests |
|------|------|-------|------|------------|--------|-------|
| 01 | Foundation | 1 | 1 | none | R-010, R-011, R-012, R-013, R-014, R-015, R-016, R-017, R-021, R-050, R-052, R-300, R-405, R-406, R-407, R-409, R-412, R-419, R-421, R-422, R-423, R-424, R-428, R-429, R-431 | 3 |
| 02 | Passkey registration | 1 | 2 | 01 | R-041, R-045, R-101, R-102, R-103, R-104, R-105, R-106, R-304, R-330, R-331, R-360, R-410, R-411, R-426 | 5 |
| 03 | Passkey sign-in | 1 | 2 | 01 | R-003, R-100, R-107, R-108, R-109, R-303, R-410, R-417, R-426 | 2 |
| 04 | Sessions, shell and cleanup | 1 | 2 | 01 | R-002, R-042, R-051, R-110, R-111, R-112, R-113, R-114, R-171, R-174, R-175, R-183, R-305, R-315, R-408, R-412, R-413, R-418 | 5 |
| 05 | Businesses list | 2 | 1 | 04 | R-007, R-043, R-115, R-116, R-117, R-118, R-119, R-120, R-301, R-306, R-316, R-360, R-400, R-414, R-427 | 4 |
| 06 | Agent keys | 2 | 1 | 04 | R-044, R-141, R-142, R-143, R-144, R-145, R-146, R-180, R-302, R-311, R-312, R-313, R-314, R-415 | 3 |
| 07 | Add business | 2 | 2 | 05 | R-021, R-121, R-122, R-123, R-124, R-125, R-126, R-127, R-128, R-307, R-317, R-400 | 6 |
| 08 | MCP endpoint and list_accounts | 2 | 2 | 05, 06 | R-001, R-004, R-005, R-053, R-147, R-148, R-149, R-182, R-200, R-208, R-209, R-210, R-211, R-265, R-268, R-340, R-341, R-353, R-354, R-355, R-404, R-415, R-425 | 5 |
| 09 | Page resolution and fb_list_posts | 3 | 1 | 08 | R-020, R-138, R-139, R-140, R-181, R-201, R-202, R-203, R-204, R-205, R-206, R-207, R-210, R-232, R-233, R-234, R-344, R-355, R-401 | 9 |
| 10 | Uploads | 3 | 1 | 08 | R-015, R-019, R-040, R-150, R-151, R-152, R-153, R-154, R-155, R-156, R-157, R-158, R-172, R-173, R-176, R-177, R-212, R-213, R-214, R-342, R-355, R-403, R-416 | 11 |
| 11 | Media serving and media items | 3 | 2 | 10 | R-006, R-040, R-159, R-160, R-161, R-162, R-163, R-164, R-165, R-166, R-167, R-168, R-169, R-170, R-178, R-179, R-215, R-216, R-217, R-218, R-219, R-220, R-221, R-360, R-416 | 11 |
| 12 | fb_update_post and fb_delete_post | 3 | 2 | 09 | R-235, R-236, R-237, R-238, R-269, R-345, R-346, R-430 | 3 |
| 13 | ig_list_media and comments | 3 | 2 | 09 | R-250, R-251, R-252, R-253, R-254, R-255, R-256, R-257, R-258, R-269, R-348, R-349, R-350, R-351, R-355, R-430 | 5 |
| 14 | get_insights | 3 | 2 | 09 | R-259, R-260, R-261, R-262, R-263, R-264, R-352, R-430 | 6 |
| 15 | Manage businesses | 3 | 3 | 07, 09 | R-018, R-129, R-130, R-131, R-132, R-133, R-134, R-135, R-136, R-137, R-308, R-309, R-310 | 5 |
| 16 | fb_create_post | 3 | 3 | 09, 11 | R-222, R-223, R-224, R-225, R-226, R-227, R-228, R-229, R-230, R-231, R-343, R-355, R-420, R-430 | 6 |
| 17 | ig_publish | 3 | 3 | 09, 11 | R-239, R-240, R-241, R-242, R-243, R-244, R-245, R-246, R-247, R-248, R-249, R-266, R-267, R-347, R-360, R-402 | 8 |

## Phases
1. **Owner can sign in.** Server, database, dashboard scaffold, passkey registration, sign-in, sessions, the signed-in shell and cleanup.
2. **Owner manages businesses and keys, and an agent can list accounts.** The Businesses screen with add, the Agent keys screen, `/mcp` with key auth, and `list_accounts`.
3. **Agents post and manage.** Page resolution, uploads and media hosting, every remaining tool, and rename, replace token and remove business.

## How it is implemented
- Each plan is implemented by one Gemini 4 Neon (high effort) implementor in its own worktree and branch, up to 4 at once. That is one wave.
- Waves run in order inside a phase. No plan in a wave depends on another plan in the same wave.
- Implementors do not review their own pull requests. Each plan's pull request merges into `release/0.1.0` once its checks pass.
- After the last wave of a phase, one review (arsenal:review) covers everything the phase merged. Its fixes land before the next phase starts.
- A plan that rebases onto `release/0.1.0` after another plan in its wave has merged resolves the conflicts in the shared files below. Each plan adds only its own lines to them.

## Shared files
- `package.json`, `bun.lock`: Plan 01 installs every dependency and adds every script the release needs. A later plan that must add a dependency says so in its pull request.
- `src/db/schema.ts`, `drizzle/` (migrations): Plan 01 creates every table. No later plan changes the schema without a note in the ledger.
- `src/server.ts`: the `Bun.serve` route table. Each plan adds its own routes.
- `src/cleanup.ts`: Plan 04 creates it; Plan 10 adds the upload steps.
- `src/mcp/tools/index.ts`: tool registration. Plan 08 creates it, and each tool plan adds one `register…(server)` line.
- `web/src/App.tsx`: the dashboard's client routes. Plan 01 creates it with one placeholder screen file per route (`web/src/screens/*.tsx`), and only Plan 04 edits it afterwards, to wrap `/` and `/keys` in `Shell`. Every other dashboard plan replaces the content of its own screen file.
- `web/src/components/ui.tsx`: the shared dashboard pieces from Plan 01 (`Button`, `Dialog`, `Banner`, `Mono`).
- `src/api/businesses.ts`, `web/src/screens/Businesses.tsx`: filled in by Plan 05 and extended by plans 07 and 15, which run in different waves.
