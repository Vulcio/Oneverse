import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import type { Request as ExpressRequest, Response as ExpressResponse } from "express";

/**
 * An Express request as a web-standard Request, for handlers written for
 * fetch (the MCP SDK's, BetterAuth's discovery helpers). The JSON body
 * Express already parsed is written back, as the client sent it.
 */
export function toWebRequest(req: ExpressRequest, origin: string): Request {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    for (const one of Array.isArray(value) ? value : [value]) headers.append(name, one);
  }
  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const body = hasBody ? (req.body === undefined ? undefined : typeof req.body === "string" ? req.body : JSON.stringify(req.body)) : undefined;
  if (body !== undefined) headers.delete("content-length");
  const controller = new AbortController();
  req.on("close", () => controller.abort());
  return new Request(new URL(req.originalUrl, origin), { method: req.method, headers, body, signal: controller.signal });
}

/** A web-standard Response written to Express, streamed (an MCP answer may be server-sent events). */
export async function sendWebResponse(res: ExpressResponse, response: Response): Promise<void> {
  res.status(response.status);
  response.headers.forEach((value, name) => res.append(name, value));
  if (!response.body) {
    res.end();
    return;
  }
  // Events are sent as they come, not held for compression.
  if (response.headers.get("content-type")?.includes("text/event-stream")) res.flushHeaders();
  await new Promise<void>((resolve, reject) => {
    Readable.fromWeb(response.body as unknown as NodeReadableStream).on("error", reject).pipe(res).on("finish", resolve).on("close", resolve);
  });
}
