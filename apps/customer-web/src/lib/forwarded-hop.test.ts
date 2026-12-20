import type * as Http from "node:http";
import { request } from "node:http";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { appendHop, peerAddress } = require("../../server/forwarded-hop.cjs") as {
  appendHop: (req: { headers: Record<string, string | string[] | undefined>; socket: { remoteAddress?: string } }) => void;
  peerAddress: (address: string | undefined) => string | undefined;
};

const req = (xff: string | undefined, remoteAddress?: string) => ({
  headers: xff === undefined ? {} : { "x-forwarded-for": xff },
  socket: { remoteAddress },
});

describe("X-Forwarded-For: this server appends its hop (Decision AU3, FE #160)", () => {
  it("appends the peer to what the previous hop sent", () => {
    const r = req("198.51.100.7, 172.18.0.5", "172.18.0.2");
    appendHop(r);
    expect(r.headers["x-forwarded-for"]).toBe("198.51.100.7, 172.18.0.5, 172.18.0.2");
  });

  it("starts the header when the caller sent none", () => {
    const r = req(undefined, "172.18.0.2");
    appendHop(r);
    expect(r.headers["x-forwarded-for"]).toBe("172.18.0.2");
  });

  it("writes IPv4-mapped IPv6 peers as IPv4, and leaves the header alone without a peer", () => {
    expect(peerAddress("::ffff:10.0.0.3")).toBe("10.0.0.3");
    expect(peerAddress("::1")).toBe("::1");
    const r = req("198.51.100.7");
    appendHop(r);
    expect(r.headers["x-forwarded-for"]).toBe("198.51.100.7");
  });

  it("is in place for every server created after the preload, before its own request listener", async () => {
    // The preload patched http.createServer; Next.js calls it through CommonJS (`require("http").createServer`), as here.
    const { createServer } = require("node:http") as typeof Http;
    let seen: string | undefined;
    const server = createServer((incoming, res) => {
      seen = incoming.headers["x-forwarded-for"] as string | undefined;
      res.end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as { port: number };
    await new Promise<void>((resolve, reject) => {
      request({ port, host: "127.0.0.1", headers: { "X-Forwarded-For": "203.0.113.9" } }, (res) => {
        res.resume();
        res.on("end", resolve);
      })
        .on("error", reject)
        .end();
    });
    server.close();
    expect(seen).toBe("203.0.113.9, 127.0.0.1");
  });
});
