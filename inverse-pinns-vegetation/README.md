# Inverse PINNs for Vegetation Drag project page

`index.html` is the interactive project page for **Inverse Physics-Informed Neural Networks for Flow Prediction and Vegetation Drag Estimation with the Shallow Water Equations with Sparse Measurements** (Danial Goodarzi, Abdolmajid Mohammadian and Soroush Abolfathi; manuscript in preparation).

## Interactive modules

| File | What it draws |
|---|---|
| `../js/3d/vegpinn.js` | Full-screen 3D WebGL vegetated-channel hero with boundary-paired gauges |
| `assets/video_abstract_PINNs4.mp4` | 1080p video abstract (1:20) with eight synced chapter jump buttons |
| `js/story.js` | Sticky 6-step 3D WebGL scroll story with gliding camera, 3D Fisher information density surface, animated boundary-paired gauge drop-in, pinned 3D labels, and live HUD |
| `js/layouts3d.js` | Interactive 3D WebGL seven-canopy benchmark & Fisher information explorer with mouse orbit and live manuscript metrics |
| `js/trainer.js` | Live 10,000-epoch two-phase Adam training simulator (`Phase A: w_eq = 0` → `Phase B: w_eq = 1`) with animated `(x, y, I)` network and truth-free momentum-residual diagnostic |
| `js/mapbias.js` | Interactive remote-sensing canopy-outline error explorer (`-2` to `+2` grid cells) comparing `u²` rim weighting against naive area scaling |
| `page.css`, `main.js` | Page-specific layout, responsive rules, WebGL fallback, and UI wiring |

Solver source codes and benchmark generators are withheld until publication.
