---
name: Viewer regression parity
description: Why a passing local viewer smoke test was insufficient for a black-viewport incident.
---
Verify image visibility on the actual route, data-source protocol, and rendering backend involved. Include returning to a previously viewed series with nondefault pan/zoom, not just opening or dragging a new series.

**Why:** Local synthetic upload tests passed while a DICOMweb CPU series-return test reproduced a fully black image. Load counters and thumbnails did not establish successful main-viewport rendering. Headless browser launch flags alone also did not establish which backend was active.

**How to apply:** Intercept all PACS requests before navigation, serve synthetic multipart DICOMweb responses, assert the actual selected CPU/WebGL backend, and inspect pixels from the viewport canvas itself. Test both backends, restore user camera state, and verify a failed active frame can recover. Do not count onboarding or error-overlay pixels as image evidence.