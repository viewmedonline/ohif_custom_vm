---
name: Proxied viewer tests
description: Why browser smoke tests need the actual workflow port in this environment.
---
For browser tests against this project, check the running workflow's exposed port and include it in the development host URL.

**Why:** An unqualified development host returned an nginx 404 during a healthy viewer run, while the same host with the workflow port loaded the app. The failure appeared to be an app-route problem until the URL was checked.

**How to apply:** Before debugging a missing browser element or assuming a route is broken, confirm the response URL and status through the same port the workflow exposes.