import { AsyncLocalStorage } from "node:async_hooks";

/** The AI app a request came through (issue #751): its client and the name it goes by. */
export interface AgentApp {
  clientId: string;
  name: string;
}

const current = new AsyncLocalStorage<AgentApp>();

/**
 * Runs `work` as done through an AI app: whatever it saves is marked "via"
 * that app (a song's history), without every service passing it along.
 * The MCP endpoint wraps each request in it.
 */
export function asAgent<T>(app: AgentApp, work: () => T): T {
  return current.run(app, work);
}

/** The AI app the work in progress came through; undefined when the person did it themselves. */
export function currentAgent(): AgentApp | undefined {
  return current.getStore();
}
