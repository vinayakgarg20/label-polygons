# label-polygons in Viv

A tissue slide in Viv 0.23 (deck.gl 9.4), with cell outlines traced in the browser from its label mask.

```bash
(cd .. && npm ci && npm run build) && npm ci && npm run dev
```

Open http://localhost:5189. `?zoom=0&x=6000&y=3000` sets the start view, in full-size pixels.

There are two data sets, both from the same Xenium lung-cancer slide ([source, license and changes](public/DATA.md)):

- `npm run dev` and `npm run build` use the sample in `public/sample.zarr`: 8192 × 4096 px, 16,683 cells. `make-sample.py` made it.
- `npm run dev:slide` shows the whole slide, 51,187 × 17,098 px, 162,254 cells. The server has only a 5.9 GB zip and sends no CORS headers, so `remote-zip.js` (a dev-server plugin) fetches just the chunks the viewer asks for. The first view can take 20 s or more to download.

## How it works

- `slide-cells.js` loads only the mask tiles in view, plus a margin, at the finest level whose pixels are not smaller than a screen pixel. The whole slide at level 3 fills in while finer tiles load.
- `mask-worker.js` reads and decodes tiles. `LabelTracer` workers trace, join and triangulate them. The page only hands the arrays to deck.gl.

## Results on the whole slide, 2026-12-29 (Apple M2, 1024 × 768 view at 2× pixel density, chunks already in the proxy's memory)

| Zoom | Mask level | Tiles | Vertices | Ready after moving there | Frame, everything drawn |
|---|---|---|---|---|---|
| 0 | 0 | 4 | 2.8 million | 0.5–0.6 s (tiles seen before) | 15–16 ms |
| −1 | 1 | 4 | 3.4 million | 1.3–1.8 s | 14 ms |
| −2 | 2 | 2 | 3.1 million | 1.0–2.0 s | 14–16 ms |
| −2.9 | 2 | 2 | same tiles | nothing to load | 15–16 ms |
| −5.5, whole slide, outlines hidden | 3 | 2 | 2.6 million | 0.1 s | 5–10 ms |

First full-detail cells after opening the page: 2.6–7.8 s across runs.

**Page freezes.** New cells cost the page one task of 50–105 ms; preparing the full-size slide on the page used to take over 2 s. Over the same six-stop tour the longest freeze was 481 ms with cells and 628 ms without, so what is left is Viv decoding and uploading its own image tiles.

**Memory.** Page heap 0.8–2.3 GB depending on how much has been visited, against 2.8 GB before with the full-size slide loaded. Up to 32 traced tiles are kept.

**Correctness.** Outlines against the mask, all screen pixels in one view per level: 0 missing and 0 extra at levels 0, 1, 2 and 3 (160,614 to 966,772 outline pixels). Earlier checks on the same layers: fill exact, out-of-view chunks skipped without changing the frame, picking right except for one-pixel edge cases.

Frame times are redraws forced one at a time and waited for, not a recorded pan. `frameCost()` in the console of the dev server repeats them.

For comparison, all 162,254 cells at full size (20.1 million vertices) in single layers, zoomed in: 269 ms a frame with deck.gl's `PathLayer`, 26 ms with `LabelOutlineLayer`.

## Things to know when using Viv

- An overlay layer is drawn only if its id contains `-#detail#`. The helper that builds this (`getVivId`) is not exported from `@hms-dbmi/viv`.
- Pass the same `selections` array on every render. A new one makes Viv load and decode every image tile again.
- Over HTTP/1.1, image tiles can use all six of the browser's connections; mask requests waited 14 s in one run. Loading the image with `priority: "low"` fixes the order. `priority: "high"` on the masks does nothing.

## Still open

- All outlines share one color.
- Cells cut by the edge of the loaded area are incomplete, but that edge is outside the view except briefly while panning.
- Joining the tiles in view is redone from scratch whenever the set of tiles changes (0.3–0.9 s, in the worker).
