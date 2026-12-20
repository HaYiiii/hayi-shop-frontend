// Smoke check of the Backoffice container image (FE #151): node scripts/image-smoke.mjs <image>
// Starts a mock API on the host and the image pointed at it, then checks what Decision AU1/AU3 need from the web
// server: `/api` passes cookies both ways and appends X-Forwarded-For, the SPA falls back to index.html, and SSE
// events arrive one by one (a buffering proxy would deliver them together when the stream ends).
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";

const image = process.argv[2] ?? "hayi-shop-backoffice-web:local";
const MOCK_PORT = 8092;
const WEB_PORT = 18080;
const name = `hayi-bo-smoke-${process.pid}`;

const mock = createServer((req, res) => {
  if (req.url.startsWith("/api/backoffice/v1/events")) {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" });
    res.write(":connected\n\n");
    let n = 0;
    const timer = setInterval(() => {
      n += 1;
      res.write(`event: tick\ndata: ${n}\n\n`);
      if (n === 3) {
        clearInterval(timer);
        res.end();
      }
    }, 700);
    return;
  }
  res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": "hy_b_csrf=t; Path=/api/backoffice" });
  res.end(JSON.stringify({ url: req.url, xff: req.headers["x-forwarded-for"] ?? null, cookie: req.headers.cookie ?? null }));
});

function check(ok, what) {
  if (!ok) throw new Error(`image smoke: ${what}`);
  console.log(`ok - ${what}`);
}

async function waitForWeb() {
  for (let i = 0; i < 50; i += 1) {
    try {
      if ((await fetch(`http://localhost:${WEB_PORT}/`)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("image smoke: the container did not start");
}

await new Promise((resolve) => mock.listen(MOCK_PORT, resolve));
execFileSync("docker", [
  "run", "-d", "--rm", "--name", name, "-p", `${WEB_PORT}:8080`, "--add-host=host.docker.internal:host-gateway",
  "-e", `HAYI_API_ORIGIN=http://host.docker.internal:${MOCK_PORT}`, image,
]);
try {
  await waitForWeb();
  check(execFileSync("docker", ["exec", name, "id", "-u"]).toString().trim() !== "0", "runs as a non-root user");

  const api = await fetch(`http://localhost:${WEB_PORT}/api/backoffice/v1/me?x=1`, {
    headers: { Cookie: "hy_b_session=s", "X-Forwarded-For": "203.0.113.9" },
  });
  const seen = await api.json();
  check(seen.url === "/api/backoffice/v1/me?x=1", "passes the path and query unchanged");
  check(seen.cookie === "hy_b_session=s", "passes the Cookie header");
  check(api.headers.get("set-cookie") === "hy_b_csrf=t; Path=/api/backoffice", "passes Set-Cookie back");
  check(typeof seen.xff === "string" && seen.xff.startsWith("203.0.113.9, "), "appends to X-Forwarded-For");

  const spa = await fetch(`http://localhost:${WEB_PORT}/admin/orders/o-1`);
  check(spa.ok && (await spa.text()).includes('<div id="root">'), "falls back to index.html for app routes");

  const stream = await fetch(`http://localhost:${WEB_PORT}/api/backoffice/v1/events`);
  const reader = stream.body.getReader();
  const arrivals = [];
  const decoder = new TextDecoder();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    for (const line of decoder.decode(value).split("\n")) if (line.startsWith("data:")) arrivals.push(Date.now());
  }
  check(arrivals.length === 3 && arrivals[2] - arrivals[0] > 1000, "streams SSE events as they are written");
} finally {
  execFileSync("docker", ["stop", name]);
  mock.close();
}
