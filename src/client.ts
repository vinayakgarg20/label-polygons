import type { TaskRequest, TaskResponse } from "./messages.js";
import type { TracedTile } from "./stitch.js";
import type { StitchedTiles, TaskArgs, TaskName, TaskResult } from "./tasks.js";
import type { LabelArray, LabelPolygons, TraceOptions } from "./types.js";

export type { StitchedTiles } from "./tasks.js";

export interface WorkerTraceOptions extends TraceOptions {
  /** Hand the mask to the worker instead of copying it. It is unusable here afterwards. */
  transfer?: boolean;
}

interface Pending {
  resolve: (result: never) => void;
  reject: (error: Error) => void;
}

/** Traces and stitches in one web worker, so the page stays responsive. Browser only. */
export class LabelTracer {
  private readonly worker: Worker;
  private readonly pending = new Map<number, Pending>();
  private nextId = 0;
  private closed: Error | null = null;

  constructor() {
    this.worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
    this.worker.onmessage = ({ data }: MessageEvent<TaskResponse>) => {
      const request = this.pending.get(data.id);
      this.pending.delete(data.id);
      if ("error" in data) request?.reject(new Error(data.error));
      else request?.resolve(data.result as never);
    };
    this.worker.onerror = (event) => {
      this.close(new Error(`label tracing worker failed: ${event.message || "could not load"}`));
    };
  }

  /** `traceLabels` in the worker. */
  trace(
    labels: LabelArray,
    width: number,
    height: number,
    { transfer = false, ...options }: WorkerTraceOptions = {},
  ): Promise<LabelPolygons> {
    return this.run("trace", [labels, width, height, options], transfer ? [labels.buffer] : []);
  }

  /** `stitchTiles` and `toDeckPolygons` in the worker. The tiles are copied and stay usable. */
  stitch(tiles: readonly TracedTile[]): Promise<StitchedTiles> {
    return this.run("stitch", [tiles], []);
  }

  terminate(): void {
    this.close(new Error("LabelTracer was terminated"));
  }

  private run<T extends TaskName>(
    task: T,
    args: TaskArgs<T>,
    transfer: ArrayBufferLike[],
  ): Promise<TaskResult<T>> {
    if (this.closed) return Promise.reject(this.closed);
    return new Promise((resolve, reject) => {
      const request = { id: this.nextId++, task, args } as TaskRequest;
      this.worker.postMessage(request, transfer as Transferable[]);
      this.pending.set(request.id, { resolve, reject });
    });
  }

  private close(reason: Error): void {
    this.closed = reason;
    this.worker.terminate();
    for (const { reject } of this.pending.values()) reject(reason);
    this.pending.clear();
  }
}
