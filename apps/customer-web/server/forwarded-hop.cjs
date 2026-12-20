// Decision AU3 (FE #160): every hop appends to X-Forwarded-For, so the backend can resolve the client through its
// trusted proxies. Next.js only sets the header when it is missing, and `src/proxy.ts` cannot see the peer address,
// so this preload adds it as each request arrives, before Next.js reads the headers:
//   node --require ./forwarded-hop.cjs server.js        (container, apps/customer-web/Dockerfile)
//   NODE_OPTIONS="--require ./server/forwarded-hop.cjs" next start
// `src/proxy.ts` then forwards the header to the backend with this hop on the end.
"use strict";

const http = require("node:http");

/** The address as the backend should log it: IPv4-mapped IPv6 (`::ffff:10.0.0.3`) as plain IPv4. */
function peerAddress(address) {
  if (!address) return undefined;
  return address.startsWith("::ffff:") && address.includes(".") ? address.slice("::ffff:".length) : address;
}

/** Appends the peer of `req` to its X-Forwarded-For (starting it when the caller sent none). */
function appendHop(req) {
  const peer = peerAddress(req.socket && req.socket.remoteAddress);
  if (!peer) return;
  const previous = req.headers["x-forwarded-for"];
  const chain = Array.isArray(previous) ? previous.join(", ") : previous;
  req.headers["x-forwarded-for"] = chain ? `${chain}, ${peer}` : peer;
}

const createServer = http.createServer;
http.createServer = function createServerWithHop(...args) {
  const server = createServer.apply(this, args);
  server.prependListener("request", appendHop);
  return server;
};

module.exports = { appendHop, peerAddress };
