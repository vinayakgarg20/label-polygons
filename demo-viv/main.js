// Viv viewer with cell outlines traced in the browser from the slide's label mask.
// ?zoom=, ?x= and ?y= set the start view, in full-size pixels.
import { SolidPolygonLayer } from "@deck.gl/layers";
import { DETAIL_VIEW_ID, PictureInPictureViewer, loadOmeZarr } from "@hms-dbmi/viv";
import { LabelOutlineLayer } from "label-polygons/outline-layer";
import { createElement as h, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { SlideCells } from "./slide-cells.js";
import { source } from "./source.js";

const params = new URLSearchParams(location.search);
const number = (key, fallback) => Number(params.get(key) ?? fallback);
const startView = {
  zoom: number("zoom", source.start.zoom),
  target: [number("x", source.start.target[0]), number("y", source.start.target[1]), 0],
};
// Viv draws a layer in a view only if the layer id contains this tag.
const viewTag = `-#${DETAIL_VIEW_ID}#`;
const color = (id) => [((id * 97) % 200) + 55, ((id * 57) % 200) + 55, ((id * 23) % 200) + 55, 150];

// Fixed objects: given a new `selections` array, Viv loads and decodes every image tile again.
const channels = {
  selections: [{ c: 0 }, { c: 1 }],
  contrastLimits: source.contrastLimits,
  colors: [[60, 120, 255], [255, 60, 160]],
};
const shown = [true, true];
const hidden = [false, false];

function cellLayers(cells, { fill, outlines }, onPick) {
  const scale = 2 ** cells.level; // where Viv puts this pyramid level
  const shared = {
    modelMatrix: [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    parameters: { depthCompare: "always" },
  };
  return [
    new SolidPolygonLayer({
      ...shared,
      id: `cells${viewTag}`,
      data: cells.fills,
      _normalize: false,
      pickable: true,
      autoHighlight: true,
      highlightColor: [255, 220, 0, 120],
      getFillColor: fill ? (_, { index }) => color(cells.polygons.labels[index]) : [0, 0, 0, 0],
      updateTriggers: { getFillColor: fill },
      onHover: ({ index }) => onPick(index >= 0 ? cells.polygons.labels[index] : null),
    }),
    outlines &&
      new LabelOutlineLayer({
        ...shared,
        id: `outlines${viewTag}`,
        polygons: cells.polygons,
        color: [255, 220, 0],
      }),
  ];
}

function useWindowSize() {
  const read = () => ({ width: window.innerWidth, height: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const update = () => setSize(read());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return size;
}

function Panel({ status, options, setOptions }) {
  const toggle = (key, label) =>
    h("label", null,
      h("input", {
        type: "checkbox",
        checked: options[key],
        onChange: ({ target }) => setOptions((now) => ({ ...now, [key]: target.checked })),
      }),
      label);
  return h("section", { id: "panel" },
    h("h1", null, "label-polygons"),
    h("p", null, "Cell outlines traced in your browser from a segmentation mask. Zoom, pan, or point at a cell."),
    h("div", { className: "toggles" },
      toggle("outlines", "Outlines"), toggle("fill", "Fill"), toggle("image", "Image")),
    h("p", { id: "status", role: "status" }, status),
    h("p", { className: "small" },
      h("a", { href: "https://github.com/vinayakgarg20/label-polygons" }, "Code"),
      " · Data: ",
      h("a", { href: "https://www.10xgenomics.com/datasets/preview-data-ffpe-human-lung-cancer-with-xenium-multimodal-cell-segmentation-1-standard" }, "10x Genomics"),
      " Xenium, human lung cancer, ",
      h("a", { href: "https://creativecommons.org/licenses/by/4.0/" }, "CC BY 4.0"),
      import.meta.env.MODE === "slide" ? "" : ", cropped and reduced to 32 brightness steps"));
}

function describe(cells, picked, error) {
  if (error) return `Could not load cells: ${error.message}`;
  if (!cells) return "Loading cells…";
  const { polygons, timing } = cells;
  return (
    `${polygons.labels.length.toLocaleString()} polygons near the view, ready in ` +
    `${((timing.traceMs + timing.stitchMs) / 1000).toFixed(1)}\u00a0s` +
    (picked === null ? "" : `. Cell ${picked}`)
  );
}

function App({ image }) {
  const size = useWindowSize();
  const [cells, setCells] = useState(null);
  const [error, setError] = useState(null);
  const [picked, setPicked] = useState(null);
  const [options, setOptions] = useState({ outlines: true, fill: false, image: true });
  const [start, setStart] = useState(startView);
  const slide = useRef(null);
  const view = useRef(startView);
  const settle = useRef(0);

  const viewChanged = useCallback(({ viewId = DETAIL_VIEW_ID, viewState }) => {
    if (viewId !== DETAIL_VIEW_ID) return;
    view.current = { zoom: viewState.zoom, target: viewState.target };
    clearTimeout(settle.current);
    settle.current = setTimeout(() => slide.current?.setView({ ...view.current, ...size }), 80);
  }, [size]);

  useEffect(() => {
    slide.current = new SlideCells({
      url: source.cells,
      // The whole slide's fifth level loses small cells, so it is left out.
      levels: image.data.slice(0, 4).map(({ shape, tileSize }) => ({
        height: shape.at(-2), width: shape.at(-1), tileSize,
      })),
      onChange: (next) => {
        setError(null);
        setCells(next);
      },
      onError: setError,
    });
    return () => slide.current.close();
  }, []);
  useEffect(() => viewChanged({ viewState: view.current }), [viewChanged]);

  const layers = useMemo(
    () => (cells ? cellLayers(cells, options, setPicked) : []),
    [cells, options.fill, options.outlines],
  );
  if (import.meta.env.DEV) Object.assign(window, { cells, layers, moveTo: (zoom, x, y) => {
    const next = { zoom, target: [x, y, 0] };
    setStart(next);
    viewChanged({ viewState: next });
  } });

  const viewStates = useMemo(() => [{ ...start, id: DETAIL_VIEW_ID }], [start]);
  return h("div", null,
    h(PictureInPictureViewer, {
      loader: image.data,
      ...channels,
      channelsVisible: options.image ? shown : hidden,
      ...size,
      overviewOn: size.width > 700,
      viewStates,
      onViewStateChange: viewChanged,
      deckProps: { layers },
    }),
    h(Panel, { status: describe(cells, picked, error), options, setOptions }));
}

if (import.meta.env.DEV) import("./measure.js");

// Browsers open only six connections per HTTP/1.1 host, and Viv's image tiles can hold them all.
// Low priority lets the much smaller mask tiles go first. (`high` on the masks changes nothing.)
const root = document.getElementById("root");
try {
  const image = await loadOmeZarr(source.image, {
    type: "multiscales",
    fetchOptions: { overrides: { priority: "low" } }, // Viv passes this on as zarrita's store options
  });
  createRoot(root).render(h(App, { image }));
} catch (error) {
  root.textContent = `Could not load the image: ${error.message}`;
}
