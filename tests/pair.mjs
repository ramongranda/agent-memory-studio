import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { once } from "node:events";
import { get, request as postRequest } from "node:https";
import { X509Certificate, generateKeyPairSync } from "node:crypto";
import {
  writeFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dir = mkdtempSync(join(tmpdir(), "studio-pair-"));
const bin = "../../target/debug/amk-dashboard";
const file = join(dir, "test.pair.json");
const env = {
  ...process.env,
  STUDIO_APNS_KEY: "",
  STUDIO_FCM_CREDENTIALS: "",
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
  assert.deepEqual(pair.push, []);
  function subscribe(token, body) {
    return new Promise((resolve, reject) => {
      const req = postRequest(
        {
          host: pair.host,
          port: pair.port,
          ca,
          method: "POST",
          path: "/v1/push",
          headers: { Authorization: "Bearer " + token },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode);
        },
      );
      req.on("error", reject);
      req.end(body);
    });
  }
  const sub = JSON.stringify({
    platform: "apns",
    token: "a".repeat(64),
    mode: 1,
    from: 22,
    until: 7,
    offset: 60,
  });
  assert.equal(await subscribe("invalid", sub), 401);
  assert.equal(await subscribe(pair.token, "{}"), 400);
  assert.equal(await subscribe(pair.token, "x".repeat(8193)), 413);
  assert.equal(await subscribe(pair.token, sub), 503);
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
    assert.equal((await send("/v1/push")).code, 404);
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
// Exercise registration with temporary keys. An empty isolated task directory
// guarantees that no delivery is attempted, even with live credentials on PATH.
{
  const root = mkdtempSync(join(tmpdir(), "studio-channels-"));
  const file = join(root, "channels.pair.json");
  const pem = (type, opts) =>
    generateKeyPairSync(type, opts).privateKey.export({
      type: "pkcs8",
      format: "pem",
    });
  const apns = join(root, "test.p8"),
    fcm = join(root, "test.json");
  writeFileSync(apns, pem("ec", { namedCurve: "prime256v1" }), { mode: 0o600 });
  writeFileSync(
    fcm,
    JSON.stringify({
      client_email: "fixture@example.invalid",
      project_id: "demo-project",
      private_key: pem("rsa", { modulusLength: 2048 }),
    }),
    { mode: 0o600 },
  );
  const proc = spawn(bin, ["pair", "127.0.0.1:0", file], {
    env: {
      ...env,
      STUDIO_STATE: root,
      STUDIO_APNS_KEY: apns,
      STUDIO_APNS_TEAM: "TEAM",
      STUDIO_APNS_KID: "KEY",
      STUDIO_APNS_ENV: "sandbox",
      STUDIO_FCM_CREDENTIALS: fcm,
    },
  });
  try {
    await once(proc.stdout, "data", { signal: AbortSignal.timeout(10000) });
    const pair = JSON.parse(readFileSync(file, "utf8"));
    assert.deepEqual(pair.push.sort(), ["apns", "fcm"]);
    const ca = new X509Certificate(
      Buffer.from(pair.certificate, "base64"),
    ).toString();
    for (const platform of pair.push) {
      for (const mode of [2, 1, 0]) {
        const status = await new Promise((resolve, reject) => {
          const req = postRequest(
            {
              host: pair.host,
              port: pair.port,
              ca,
              method: "POST",
              path: "/v1/push",
              headers: { Authorization: "Bearer " + pair.token },
            },
            (res) => {
              res.resume();
              resolve(res.statusCode);
            },
          );
          req.on("error", reject);
          req.end(
            JSON.stringify({
              platform,
              mode,
              token: "a".repeat(64),
              from: 22,
              until: 7,
              offset: 60,
            }),
          );
        });
        assert.equal(status, 204);
      }
    }
    console.log(
      "PASS APNs and FCM registration, priority update and revocation",
    );
  } finally {
    proc.kill();
    rmSync(root, { recursive: true, force: true });
  }
}
