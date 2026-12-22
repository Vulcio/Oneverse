import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { S3StorageDriver } from "./s3-storage.driver.js";

describe("a file sent to an S3-compatible provider (issue #780)", () => {
  let server: Server;
  let folder: string;
  let requests: { body: Buffer; headers: IncomingHttpHeaders }[];
  /** What the provider answers, in turn; then 200. */
  let answers: number[];

  beforeEach(async () => {
    requests = [];
    answers = [];
    folder = await mkdtemp(join(tmpdir(), "s3-driver-"));
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        requests.push({ body: Buffer.concat(chunks), headers: request.headers });
        response.statusCode = answers.shift() ?? 200;
        response.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  });
  afterEach(async () => {
    server.close();
    await rm(folder, { recursive: true, force: true });
  });

  const driver = () => new S3StorageDriver({ accountId: "a", accessKeyId: "k", secretAccessKey: "s", bucket: "b", endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}` });
  const send = async (bytes: Buffer) => {
    const path = join(folder, "file");
    await writeFile(path, bytes);
    await driver().putFile("hash", path, bytes.length, "video/mp4");
  };

  it("goes as its own bytes, not in chunks some providers refuse", async () => {
    const bytes = Buffer.alloc(300_000, 5);
    await send(bytes);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.body.equals(bytes)).toBe(true);
    expect(requests[0]!.headers["content-encoding"]).toBeUndefined();
  });

  it("is read and sent again when the provider fails, not when it refuses", async () => {
    const bytes = Buffer.alloc(300_000, 6);
    answers = [503];
    await send(bytes);
    expect(requests).toHaveLength(2);
    expect(requests[1]!.body.equals(bytes)).toBe(true);
    requests = [];
    answers = [403, 403, 403];
    await expect(send(bytes)).rejects.toThrow();
    expect(requests).toHaveLength(1);
  });

  it("lists a bucket page by page, each object with its size and when it was stored (issue #794)", async () => {
    const page = (keys: string[], next?: string) =>
      `<?xml version="1.0"?><ListBucketResult><IsTruncated>${!!next}</IsTruncated>${next ? `<NextContinuationToken>${next}</NextContinuationToken>` : ""}${keys.map((key) => `<Contents><Key>${key}</Key><Size>12</Size><LastModified>2026-12-01T10:00:00.000Z</LastModified></Contents>`).join("")}</ListBucketResult>`;
    const asked: string[] = [];
    server.removeAllListeners("request");
    server.on("request", (request, response) => {
      const token = new URL(request.url!, "http://bucket").searchParams.get("continuation-token");
      asked.push(token ?? "first");
      response.setHeader("Content-Type", "application/xml");
      response.end(token ? page(["c"]) : page(["a", "b"], "more"));
    });
    const objects = [];
    for await (const object of driver().listObjects()) objects.push(object);
    expect(asked).toEqual(["first", "more"]);
    expect(objects.map((object) => object.key)).toEqual(["a", "b", "c"]);
    expect(objects[0]).toEqual({ key: "a", sizeBytes: 12, storedAt: new Date("2026-12-01T10:00:00.000Z") });
  });
});
