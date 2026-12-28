import type { Tool, ToolExecutionOptions } from "ai";

import type { agentTools } from "../tools/index.ts";

/** What became of the calls in one step, by their ids. */
export interface StepCalls {
  asked: string[];
  /** These have begun, so they may have changed something. */
  begun: Set<string>;
  /** There were too many before these. */
  refused: Set<string>;
}

const TOO_MANY = "Not done: these were too many at once. Look at what the others gave, and ask for this again in the next step if you still need it.";
const TOO_LATE =
  "It took too long, so it is not known whether it was done. When it only looks something up, go on without it. When it changes something, do not do it again by yourself, and tell the user to look whether it is there.";

/**
 * The same tools, for one step. The SDK only tells a tool that its time is up, and then goes on waiting for it. One that
 * does not listen would hold up the reply for good.
 */
export function guarded(tools: typeof agentTools, calls: StepCalls): typeof agentTools {
  const guard = ([name, tool]: [string, Tool]) => {
    const execute = async (input: unknown, options: ToolExecutionOptions<unknown>) => {
      if (calls.refused.has(options.toolCallId)) throw new Error(TOO_MANY);
      calls.begun.add(options.toolCallId);
      const work = (async () => tool.execute?.(input as never, options as never))();
      return untilLate(work, options.abortSignal);
    };
    return [name, { ...tool, execute }];
  };
  return Object.fromEntries(Object.entries(tools as Record<string, Tool>).map(guard)) as typeof agentTools;
}

function untilLate<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  return new Promise((resolve, reject) => {
    // The web tools say something better themselves, and are heard first.
    const stop = () => setImmediate(() => reject(new Error(TOO_LATE)));
    signal?.addEventListener("abort", stop, { once: true });
    void work.then(resolve, reject).finally(() => signal?.removeEventListener("abort", stop));
  });
}
