---
name: Preview proxy lifecycle
description: Environment-specific reason a workflow restart can fail despite a healthy old preview.
---
An application workflow restart can leave a prior launcher and its project-local nginx proxy alive. The next launcher then fails to bind the proxy port while the old viewer may still answer requests.

**Why:** A failed restart reported an occupied proxy port, but process inspection showed the older launcher and its nginx process still running. A second blind restart would repeat the collision.

**How to apply:** Check the process owning the port and confirm its command belongs to this project before stopping it. Do not kill an unrelated listener or interpret the bind failure as a DICOM rendering error.