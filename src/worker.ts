/// <reference lib="webworker" />
import type { TaskRequest, TaskResponse } from "./messages.js";
import { tasks } from "./tasks.js";

const scope = self as unknown as DedicatedWorkerGlobalScope;

function run(request: TaskRequest) {
  return request.task === "trace" ? tasks.trace(...request.args) : tasks.stitch(...request.args);
}

scope.onmessage = ({ data: request }: MessageEvent<TaskRequest>) => {
  const { id } = request;
  try {
    const { result, transfer } = run(request);
    const response: TaskResponse = { id, result };
    scope.postMessage(response, transfer as Transferable[]);
  } catch (error) {
    const response: TaskResponse = {
      id,
      error: error instanceof Error ? error.message : String(error),
    };
    scope.postMessage(response);
  }
};
