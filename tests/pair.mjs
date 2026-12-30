import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { once } from "node:events";
import { get } from "node:https";
import { X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "studio-pair-"));
const bin = "../../target/debug/amk-dashboard";
const file = join(dir, "test.pair.json");
const env = {
  ...process.env,
  AMK_REPO: dir,
  SKYVEKTOR_REPO: dir,
  STUDIO_STATE: dir,
  STUDIO_DEVOPS_REPORT: join(dir, "missing"),
};
const server = spawn(bin, ["pair", "127.0.0.1:0", file], {
  env,
  stdio: ["ignore", "pipe", "inherit"],
});
try {
  await once(server.stdout, "data", { signal: AbortSignal.timeout(10000) });
  const pair = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(pair.schema, "agent.pair.v1");
  if (process.platform !== "win32")
    assert.equal(statSync(file).mode & 0o077, 0);
  const ca = new X509Certificate(
    Buffer.from(pair.certificate, "base64"),
  ).toString();
  const request = (path, token) =>
    new Promise((resolve, reject) => {
      get(
        {
          host: pair.host,
          port: pair.port,
          ca,
          path,
          headers: { Authorization: "Bearer " + token },
        },
        (res) => {
          let body = "";
          res.on("data", (chunk) => (body += chunk));
          res.on("end", () => resolve({ code: res.statusCode, body }));
        },
      ).on("error", reject);
    });
  assert.equal((await request("/v1/mobile", "invalid")).code, 401);
  assert.equal((await request("/api/overview", pair.token)).code, 404);
  const child = spawn(
    bin,
    ["track", "local", "test", "--", process.execPath, "-e", "process.exit(7)"],
    { env },
  );
  assert.equal((await once(child, "exit"))[0], 7);
  const response = await request("/v1/mobile", pair.token);
  assert.equal(response.code, 200);
  assert(!response.body.includes(pair.token));
  assert(!response.body.includes("process.exit"));
  const report = JSON.parse(response.body);
  assert.equal(report.schema, "amk.mobile.v1");
  assert.deepEqual(report.alerts, [
    {
      agent: "local",
      kind: "test",
      status: "failed",
      updated: report.alerts[0].updated,
      count: 1,
    },
  ]);
  assert(Number.isSafeInteger(report.alerts[0].updated));
  assert(
    report.sections[4].rows.some(
      (r) => r.label === "local · test" && r.detail.startsWith("Fallida"),
    ),
  );
  console.log(
    "PASS TLS pairing, denied access, exit status, redacted mobile activity",
  );
} finally {
  server.kill();
  rmSync(dir, { recursive: true, force: true });
}

for (const choice of ["approve", "reject"]) {
  const root = mkdtempSync(join(tmpdir(), "studio-review-"));
  const file = join(root, "review.pair.json");
  const child = spawn(
    bin,
    ["review", "127.0.0.1:0", file, "Synthetic review"],
    { env },
  );
  const exit = once(child, "exit");
  try {
    await once(child.stdout, "data", { signal: AbortSignal.timeout(10000) });
    const pair = JSON.parse(readFileSync(file, "utf8"));
    const ca = new X509Certificate(
      Buffer.from(pair.certificate, "base64"),
    ).toString();
    const send = (path, method = "POST", token = pair.token) =>
      new Promise((resolve, reject) => {
        const req = get(
          {
            method,
            host: pair.host,
            port: pair.port,
            ca,
            path,
            headers: { Authorization: "Bearer " + token },
          },
          (res) => {
            let body = "";
            res.on("data", (chunk) => (body += chunk));
            res.on("end", () => resolve({ code: res.statusCode, body }));
          },
        );
        req.on("error", reject);
      });
    const data = await send("/v1/mobile", "GET");
    const { review } = JSON.parse(data.body);
    assert.equal(review.subject, "Synthetic review");
    const url = "/v1/decision/" + review.id + "/" + choice;
    assert.equal((await send(url, "POST", "bad")).code, 403);
    assert.equal((await send("/v1/decision/unknown/approve")).code, 403);
    assert.equal((await send(url)).code, 204);
    assert.equal((await send(url)).code, 409);
    assert.equal((await exit)[0] === 0, choice === "approve");
  } finally {
    child.kill();
    rmSync(root, { recursive: true, force: true });
  }
}
console.log(
  "PASS one-time decisions, invalid IDs, unauthorized requests, replay and rejection",
);
