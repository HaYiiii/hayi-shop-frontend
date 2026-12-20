// Smoke check of the Customer Web container image (FE #151, FE #160): node scripts/image-smoke.mjs <image>
// Starts a mock API on the host and the image pointed at it, then checks the same-origin pass-through (Decision
// AU1/AU3): method, path, query, body and cookies reach the backend unchanged, `Set-Cookie` comes back, this hop is
// appended to X-Forwarded-For, and `/api/backoffice` is not served. SSE is checked by the `order-live` E2E.
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";

const image = process.argv[2] ?? "hayi-shop-customer-web:local";
const MOCK_PORT = 8093;
const WEB_PORT = 13000;
const name = `hayi-cw-smoke-${process.pid}`;

const mock = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    res.writeHead(200, { "Content-Type": "application/json", "Set-Cookie": "hy_c_csrf=t; Path=/api/customer" });
    res.end(JSON.stringify({ method: req.method, url: req.url, body, xff: req.headers["x-forwarded-for"] ?? null, cookie: req.headers.cookie ?? null }));
  });
});

function check(ok, what) {
  if (!ok) throw new Error(`image smoke: ${what}`);
  console.log(`ok - ${what}`);
}

async function waitForWeb() {
  for (let i = 0; i < 100; i += 1) {
    try {
      await fetch(`http://localhost:${WEB_PORT}/forgot-password`);
      return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("image smoke: the container did not start");
}

await new Promise((resolve) => mock.listen(MOCK_PORT, resolve));
execFileSync("docker", [
  "run", "-d", "--rm", "--name", name, "-p", `${WEB_PORT}:3000`, "--add-host=host.docker.internal:host-gateway",
  "-e", `HAYI_API_ORIGIN=http://host.docker.internal:${MOCK_PORT}`, image,
]);
try {
  await waitForWeb();
  check(execFileSync("docker", ["exec", name, "id", "-u"]).toString().trim() !== "0", "runs as a non-root user");

  const api = await fetch(`http://localhost:${WEB_PORT}/api/customer/v1/orders?page=2`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Cookie: "hy_c_session=s", "X-Forwarded-For": "203.0.113.9" },
    body: JSON.stringify({ a: 1 }),
  });
  const seen = await api.json();
  check(seen.method === "POST" && seen.url === "/api/customer/v1/orders?page=2", "passes method, path and query unchanged");
  check(seen.body === '{"a":1}', "passes the body");
  check(seen.cookie === "hy_c_session=s", "passes the Cookie header");
  check(api.headers.get("set-cookie") === "hy_c_csrf=t; Path=/api/customer", "passes Set-Cookie back");
  const hops = (seen.xff ?? "").split(",").map((h) => h.trim());
  check(hops.length === 2 && hops[0] === "203.0.113.9" && hops[1] !== "", `appends its hop to X-Forwarded-For (${seen.xff})`);

  const pub = await fetch(`http://localhost:${WEB_PORT}/api/public/v1/branches`);
  check((await pub.json()).url === "/api/public/v1/branches", "passes the public API");

  const bo = await fetch(`http://localhost:${WEB_PORT}/api/backoffice/v1/me`);
  check(bo.status === 404, "does not serve /api/backoffice");
} finally {
  execFileSync("docker", ["stop", name]);
  mock.close();
}
