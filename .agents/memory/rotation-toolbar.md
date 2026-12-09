---
name: Rotation toolbar distinction
description: Why the prominent rotation action differs from 3D trackball rotation.
---
The prominent rotation action is the 90-degree image turn, not 3D trackball rotation. Keep 3D rotation accessible for volume viewports without presenting it as the ordinary image rotation action.

**Why:** A prominent 3D rotation control on ordinary 2D images looks like a broken rotation button because it is disabled there. The 90-degree action is applicable to the common 2D workflow.

**How to apply:** When reorganizing viewer controls, distinguish one-shot image rotation from an interactive 3D viewport tool; do not silently substitute one for the other.