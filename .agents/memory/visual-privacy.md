---
name: Safe visual verification
description: Why viewer visual tests must avoid live clinical data.
---
Use synthetic local DICOM images and intercepted empty study queries for visual verification.

**Why:** The development PACS has shown identifiable patient information; taking ordinary screenshots of its study list or viewer can expose it in shared test output.

**How to apply:** Keep screenshots and test artifacts free of real patient data. Test presentation with generated images; verify network health separately without printing response bodies.