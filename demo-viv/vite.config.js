import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { remoteZip } from "./remote-zip.js";

// 10x Genomics Xenium 2.0.0 human lung cancer (CC BY 4.0), converted by scverse.
const SLIDE =
  "https://scverse-exampledata.s3.eu-west-1.amazonaws.com/spatialdata/spatialdata-sandbox/" +
  "xenium_2.0.0_io_spatialdata_0.9.1a2.dev0%2Bgd5a8cacbd.d20261217_spatialdata_io_0.7.3.zip";

const dist = (file) => fileURLToPath(new URL(`../dist/${file}.js`, import.meta.url));

// `--mode slide` shows the whole slide through a dev-server proxy; otherwise the bundled sample.
export default defineConfig(({ mode }) => ({
  base: "./",
  plugins: mode === "slide" ? [remoteZip({ url: SLIDE, prefix: "/slide", root: "data.zarr" })] : [],
  resolve: {
    alias: ["client", "deck", "outline-layer"].map((name) => ({
      find: `label-polygons/${name}`,
      replacement: dist(name),
    })),
    // The package folder has its own deck.gl for tests; the page must use only Viv's.
    dedupe: ["@deck.gl/core", "@luma.gl/core", "@luma.gl/engine"],
  },
  worker: { format: "es" },
  build: { target: "esnext", chunkSizeWarningLimit: 4000 },
  server: { fs: { allow: [".."] } },
  optimizeDeps: { esbuildOptions: { target: "esnext" } },
}));
