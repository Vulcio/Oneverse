import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { clientMetadataFetch, fetchClientMetadata } from "./client-metadata-fetch.js";

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === "/moved") {
      res.writeHead(302, { location: "/oauth/client.json" }).end();
      return;
    }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ client_id: `${base}/oauth/client.json`, client_name: "Test agent", accept: req.headers.accept }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

describe("clientMetadataFetch", () => {
  // Locally (private host and http allowed here): the request really goes through the guarded connection.
  const local = clientMetadataFetch({ allowPrivate: true });

  it("reads a metadata document through the guarded connection", async () => {
    const response = await local(`${base}/oauth/client.json`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ client_name: "Test agent", accept: "application/json" });
  });

  it("doesn't follow a redirect", async () => {
    const response = await local(`${base}/moved`);
    expect(response.status).toBe(302);
  });

  it("refuses http and private hosts for outside apps", async () => {
    await expect(fetchClientMetadata(`${base}/oauth/client.json`)).rejects.toThrow(/https/);
    await expect(fetchClientMetadata("https://127.0.0.1/oauth/client.json")).rejects.toThrow();
  });
});
