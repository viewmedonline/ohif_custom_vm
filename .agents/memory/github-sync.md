---
name: GitHub sync and PRs
description: How changes reach GitHub for this repo without leaking PACS keys or patient screenshots
---
Prefer PRs to `develop` when it exists. Check live heads with `git ls-remote --heads origin` before choosing a base; never reset local work automatically.
`attached_assets/` is ignored only locally (`.git/info/exclude`) because user screenshots may show patient data. The PACS key is per client (`PACS_API_KEY`); the repo only holds the placeholder `API_KEY_DEL_CLIENTE`.
**Why:** the user asked for PRs to develop, said each client uses a different key, and chose to leave the screenshots out of the repo.
**How to apply:** a stale local `origin/develop` survived remote deletion after a merge to `master`. Check live branches and local edits before syncing. Never push keys or screenshots.
