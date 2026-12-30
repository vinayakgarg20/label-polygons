// The two data sets the page can show. Both are the same Xenium slide.
const sample = {
  image: "sample.zarr/image",
  cells: "sample.zarr/cells",
  contrastLimits: [[0, 255], [0, 255]],
  start: { zoom: -1, target: [4096, 2048, 0] },
};
const slide = {
  image: "slide/images/morphology_focus",
  cells: "slide/labels/cell_labels",
  contrastLimits: [[100, 6000], [50, 3000]],
  start: { zoom: -5.5, target: [25600, 8500, 0] },
};
const chosen = import.meta.env.MODE === "slide" ? slide : sample;

export const source = {
  ...chosen,
  image: new URL(chosen.image, document.baseURI).href,
  cells: new URL(chosen.cells, document.baseURI).href,
};
