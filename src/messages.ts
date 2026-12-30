import type { TaskArgs, TaskName, TaskResult } from "./tasks.js";

export type TaskRequest = {
  [T in TaskName]: { id: number; task: T; args: TaskArgs<T> };
}[TaskName];

export type TaskResponse =
  | { id: number; result: TaskResult<TaskName> }
  | { id: number; error: string };
