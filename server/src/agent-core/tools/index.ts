import type { ToolSet } from "ai";

import { getCurrentTime } from "./get-current-time.ts";

export const agentTools = {
  getCurrentTime,
} satisfies ToolSet;
