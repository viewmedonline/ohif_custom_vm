---
name: Narrow viewer toolbar
description: Why the viewer keeps labeled tools in a scrollable row on narrow screens.
---
On narrow screens, keep the labeled tools in a horizontally scrollable row below the brand and patient actions rather than hiding tools, dropping labels, or overlaying clinical information.

**Why:** Permanent labels make the primary toolbar wider than the available space. Losing access to a tool or covering clinical details would be worse than an extra header row.

**How to apply:** When adjusting viewer header spacing or responsive behavior, preserve the labels and every action; use synthetic DICOM images for visual checks.

When the toolbar can move to another row, size the image area from the actual remaining viewport space rather than subtracting a fixed header height.

**Why:** A fixed one-row subtraction cropped the bottom of the image after the studies panel collapsed and the toolbar wrapped on desktop.

**How to apply:** Test both the left alignment and the image area's lower edge with the studies panel open, collapsed, and resized.