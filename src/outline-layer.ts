import {
  type Color,
  type DefaultProps,
  Layer,
  type LayerProps,
  type UpdateParameters,
  project32,
} from "@deck.gl/core";
import type { Buffer } from "@luma.gl/core";
import { Geometry, Model } from "@luma.gl/engine";
import { type OutlineChunk, RING_BREAK, buildOutlineChunks } from "./outline-chunks.js";
import type { LabelPolygons } from "./types.js";

export interface LabelOutlineLayerProps extends LayerProps {
  polygons: LabelPolygons | null;
  color?: Color;
  /** Line width in screen pixels. */
  width?: number;
  /**
   * Skip outlines where the average cell is narrower than this many screen
   * pixels, because they would merge into a solid block. 0 always draws them.
   */
  minCellSize?: number;
}

type RequiredProps = Required<
  Pick<LabelOutlineLayerProps, "polygons" | "color" | "width" | "minCellSize">
>;

interface GpuChunk {
  edges: Buffer;
  edgeCount: number;
  bounds: Bounds;
  cellSize: number;
}

/** What the camera shows, in the polygons' own coordinates. */
interface View {
  bounds: Bounds;
  pixelsPerUnit: number;
}

type Bounds = OutlineChunk["bounds"];

// A type, not an interface, because deck.gl's state needs an index signature.
type State = {
  model: Model;
  chunks: GpuChunk[];
};

const outlineUniforms = {
  name: "outline",
  vs: `\
uniform outlineUniforms {
  vec4 color;
  float width;
} outline;
`,
  fs: `\
uniform outlineUniforms {
  vec4 color;
  float width;
} outline;
`,
  uniformTypes: { color: "vec4<f32>", width: "f32" },
} as const;

// Each instance is one polygon edge, drawn as a rectangle that reaches half a
// line width past both ends. Edges meet at right angles, so that alone gives
// square corners without any joint geometry.
const vs = `\
#version 300 es
#define SHADER_NAME label-outline-layer-vertex-shader
in vec2 corner;
in vec2 instanceStart;
in vec2 instanceEnd;
void main(void) {
  if (max(instanceStart.x, instanceEnd.x) >= ${(RING_BREAK / 10).toExponential()}) {
    gl_Position = vec4(0.0);
    return;
  }
  geometry.worldPosition = vec3(instanceStart, 0.0);
  vec3 start = project_position(vec3(instanceStart, 0.0), vec3(0.0));
  vec3 end = project_position(vec3(instanceEnd, 0.0), vec3(0.0));
  vec2 along = normalize(end.xy - start.xy);
  vec2 across = vec2(-along.y, along.x);
  float halfWidth = project_pixel_size(outline.width) / 2.0;
  vec3 position = mix(start, end, corner.x * 0.5 + 0.5);
  position.xy += (along * corner.x + across * corner.y) * halfWidth;
  geometry.position = vec4(position, 1.0);
  gl_Position = project_common_position_to_clipspace(geometry.position);
  DECKGL_FILTER_GL_POSITION(gl_Position, geometry);
}
`;

const fs = `\
#version 300 es
#define SHADER_NAME label-outline-layer-fragment-shader
precision highp float;
out vec4 fragColor;
void main(void) {
  fragColor = outline.color;
  DECKGL_FILTER_COLOR(fragColor, geometry);
}
`;

const defaultProps: DefaultProps<LabelOutlineLayerProps> = {
  polygons: { type: "object", value: null },
  color: { type: "color", value: [255, 220, 0] },
  width: { type: "number", min: 0, value: 1 },
  minCellSize: { type: "number", min: 0, value: 6 },
};

/**
 * deck.gl layer that outlines every polygon in one color. Made for whole slides:
 * it takes the tracer's output as it is and skips parts that are out of view.
 * Not pickable; put a transparent `SolidPolygonLayer` under it for that.
 */
export class LabelOutlineLayer extends Layer<RequiredProps> {
  static layerName = "LabelOutlineLayer";
  static defaultProps = defaultProps;

  declare state: State;

  getShaders() {
    return super.getShaders({ vs, fs, modules: [project32, outlineUniforms] });
  }

  initializeState(): void {
    this.setState({ chunks: [] });
  }

  updateState(params: UpdateParameters<Layer<RequiredProps>>): void {
    super.updateState(params);
    const { props, oldProps, changeFlags } = params;
    if (!this.state.model || changeFlags.extensionsChanged) {
      this.state.model?.destroy();
      this.setState({ model: this.createModel() });
    }
    if (props.polygons !== oldProps.polygons) {
      this.destroyChunks();
      this.setState({ chunks: this.uploadChunks(props.polygons) });
    }
  }

  finalizeState(context: this["context"]): void {
    super.finalizeState(context);
    this.destroyChunks();
    this.state.model?.destroy();
  }

  draw(): void {
    const { model, chunks } = this.state;
    const { color, width, opacity, minCellSize } = this.props;
    const [r, g, b, a = 255] = color;
    model.shaderInputs.setProps({
      outline: { color: [r / 255, g / 255, b / 255, (a / 255) * opacity], width },
    });
    const view = this.flatView();
    for (const { edges, edgeCount, bounds, cellSize } of chunks) {
      if (view && !overlaps(bounds, view.bounds)) continue;
      if (view && cellSize * view.pixelsPerUnit < minCellSize) continue;
      model.setAttributes({ edges });
      model.setInstanceCount(edgeCount);
      model.draw(this.context.renderPass);
    }
  }

  private createModel(): Model {
    const { device } = this.context;
    return new Model(device, {
      ...this.getShaders(),
      id: this.props.id,
      geometry: new Geometry({
        topology: "triangle-strip",
        attributes: {
          corner: { size: 2, value: new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]) },
        },
      }),
      isInstanced: true,
      bufferLayout: [
        {
          name: "edges",
          stepMode: "instance",
          byteStride: 8,
          attributes: [
            { attribute: "instanceStart", format: "float32x2", byteOffset: 0 },
            { attribute: "instanceEnd", format: "float32x2", byteOffset: 8 },
          ],
        },
      ],
    });
  }

  private uploadChunks(polygons: LabelPolygons | null): GpuChunk[] {
    if (!polygons) return [];
    return buildOutlineChunks(polygons).map(({ vertices, bounds, cellSize }) => ({
      edges: this.context.device.createBuffer(vertices),
      edgeCount: vertices.length / 2 - 1,
      bounds,
      cellSize,
    }));
  }

  private destroyChunks(): void {
    for (const { edges } of this.state.chunks) edges.destroy();
  }

  /** Null for maps and rotated or flattened layers: nothing is skipped there. */
  private flatView(): View | null {
    const { viewport } = this.context;
    if (viewport.isGeospatial) return null;
    const m = this.props.modelMatrix;
    const [scaleX, scaleY, shiftX, shiftY] = m ? [m[0], m[5], m[12], m[13]] : [1, 1, 0, 0];
    if (m && (m[1] !== 0 || m[4] !== 0 || scaleX === 0 || scaleY === 0)) return null;
    const margin = this.props.width / viewport.scale;
    const [x0, y0, x1, y1] = viewport.getBounds();
    const xs = [(x0 - margin - shiftX) / scaleX, (x1 + margin - shiftX) / scaleX];
    const ys = [(y0 - margin - shiftY) / scaleY, (y1 + margin - shiftY) / scaleY];
    return {
      bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
      pixelsPerUnit: viewport.scale * Math.min(Math.abs(scaleX), Math.abs(scaleY)),
    };
  }
}

function overlaps(a: Bounds, b: Bounds): boolean {
  return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
}
