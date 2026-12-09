---
name: GitHub sync and PRs
description: How changes reach GitHub for this repo without leaking PACS keys or patient screenshots
---
Changes go to GitHub as PRs into `develop` (repo viewmedonline/ohif_custom_vm). After a PR merges, local `develop` is reset to `origin/develop` so the Git pane does not show conflicts.
`attached_assets/` is ignored only locally (`.git/info/exclude`) because user screenshots may show patient data. The PACS key is per client (`PACS_API_KEY`); the repo only holds the placeholder `API_KEY_DEL_CLIENTE`.
**Why:** the user asked for PRs to develop, said each client uses a different key, and chose to leave the screenshots out of the repo.
**How to apply:** build PR branches from `origin/develop`, check for keys and screenshots before pushing, and never push a local history that contains a real key.
