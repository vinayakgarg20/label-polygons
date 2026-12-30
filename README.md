# label-polygons

Turn a segmentation mask (one cell id per pixel, as Cellpose or StarDist produce) into polygons, in the browser or Node.

- One polygon per connected piece, with its cell id and its holes.
- Exact: outlines follow pixel edges, so filling the polygons gives back the same mask.
- Ids up to 4,294,967,295.
- Plain JavaScript, no WebAssembly.
- Output is flat typed arrays that deck.gl can draw without per-cell objects.

[Try it on a real tissue slide](https://vinayakgarg20.github.io/label-polygons/), or install it:

```bash
npm install label-polygons
```

[![Yellow cell outlines over a fluorescence image of lung tissue](docs/demo.jpg)](https://vinayakgarg20.github.io/label-polygons/)

<sub>Image: 10x Genomics, CC BY 4.0. [Source and changes](demo-viv/public/DATA.md).</sub>

## Use

```js
import { traceLabels, toGeoJSON } from "label-polygons";

const polygons = traceLabels(mask, width, height); // Uint8Array, Uint16Array or Uint32Array
polygons.labels[0]; // cell id of the first polygon
const geojson = toGeoJSON(polygons); // pixel coordinates, y down
```

The arrays use the GeoArrow polygon layout; see `LabelPolygons` in [src/types.ts](src/types.ts).

In a web worker (browser only):

```js
import { LabelTracer } from "label-polygons/client";

const tracer = new LabelTracer();
const polygons = await tracer.trace(mask, width, height);

// join tiles and prepare the deck.gl data there too
const slide = await tracer.stitch(tiles); // slide.polygons, slide.fills
```

With deck.gl 9.1 or later:

```js
import { SolidPolygonLayer } from "@deck.gl/layers";
import { toDeckPolygons } from "label-polygons/deck";
import { LabelOutlineLayer } from "label-polygons/outline-layer";

new SolidPolygonLayer({ id: "cells", data: toDeckPolygons(polygons), _normalize: false, pickable: true });
new LabelOutlineLayer({ id: "outlines", polygons, color: [255, 220, 0], width: 1 });
// a picked index is a polygon: polygons.labels[index]
```

`LabelOutlineLayer` is made for whole slides. It skips cells outside the view, and hides outlines where cells are under 6 pixels wide on screen (`minCellSize`), because they would merge into a solid block. It draws all outlines in one color. For a color per cell on a small mask, use `toDeckOutlines` with deck.gl's `PathLayer`.

For a mask that comes in tiles, trace each with its position and join the cells cut by tile edges:

```js
import { stitchTiles, traceLabels } from "label-polygons";

const tiles = crops.map(({ data, x, y, width, height }) => ({
  polygons: traceLabels(data, width, height, { origin: [x, y] }),
  x, y, width, height,
}));
const polygons = stitchTiles(tiles);
```

## Limits

- Tiles must not overlap, and a cell must have the same id in every tile. Matching ids between tiles segmented separately is not done here.
- Pixels of one cell that touch only at a corner become separate polygons with the same id (4-connectivity).
- Outlines are pixel stairs. There is no smoothing or simplification.
- `toDeckPolygons` takes about 0.1 s per million vertices and blocks the page if called there. Use `LabelTracer.stitch`, which runs it in the worker.
- For a whole slide, load only the mask tiles in view, at the pyramid level that suits the zoom. [demo-viv](demo-viv/README.md) does this in `slide-cells.js`.
- Working memory is about 4 bytes per pixel on top of the mask.

## Speed

Apple M2, one thread, Node 20, real Cellpose masks tiled 4×4. Median of 5 runs for this package and 3 for the others.

| | 9,856 cells, 18 Mpx | 44,544 cells, 22 Mpx |
|---|---|---|
| label-polygons | 0.10 s | 0.18 s |
| rasterio `shapes` | 0.86 s | 2.2 s |
| scikit-image `find_contours` per cell | 0.99 s | 3.3 s |

All three reproduce every cell exactly. The Python times include building Python lists; making GeoJSON here adds about 0.1 s for 44,544 cells.

## Develop

- `npm test` builds and runs the tests.
- `npm run check-package` packs the package and uses it from an empty project.
- `npm run demo` opens a small page with made-up cells.
- [demo-viv](demo-viv/README.md) is the page linked above. It can also show the whole slide, 162,254 cells.
