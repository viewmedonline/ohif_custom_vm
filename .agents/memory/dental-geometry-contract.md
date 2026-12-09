---
name: Dental geometry and lifecycle contract
description: Why dental measurements and mode switching cannot reuse generic planar or route assumptions.
---
Keep the general viewer mounted while the dental workspace is active, and isolate its interactions instead of entering the normal OHIF mode teardown.

**Why:** The existing mode lifecycle clears measurements and destroys rendering services. A simple route switch would violate the agreed preservation of the user's general-viewer context.

**How to apply:** Validate entry/return with nondefault camera state and measurements; do not replace the workspace transition with a route change without explicit snapshot/restore coverage.

Only measure on defined physical planes; a curved panorama is not an ordinary planar image.

**Why:** Screen-space distances across a curved reformation do not generally equal Euclidean anatomical distances. Existing planar tools would give deceptively plausible numbers.

**How to apply:** Require an explicit mathematical interpretation and independent validation before enabling CPR measurements. Arc edits must not silently relocate measurements stored on dependent transverse planes.

Explicitly release locally generated Cornerstone slice images as well as their volume.

**Why:** In the installed Cornerstone implementation, removing a local volume does not remove its generated cached slice images. Their typed-array views retain the entire source buffer, so repeated entry can retain one full volume per visit.

**How to apply:** Track only the component-owned image IDs, remove them on normal and failed disposal, and test repeated entry using real cache queries. Never purge shared general-viewer images to compensate.