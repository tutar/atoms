export interface Demo {
  id: string;
  name: string;
  prompt: string;
  updatedAt: number;
  status: string;
}

const activeStatuses = [
  "queued",
  "running",
  "waiting_input",
  "verifying",
  "repairing",
] as const;
export type TaskStatus =
  | (typeof activeStatuses)[number]
  | "failed"
  | "cancelled"
  | "succeeded"
  | "interrupted"
  | "timed_out";
export function isTerminal(status: TaskStatus) {
  return !activeStatuses.some((value) => value === status);
}
