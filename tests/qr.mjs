import { createRequire } from "node:module";
import { request } from "node:https";
import { X509Certificate } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const require = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
);
const { chromium } = require("playwright");
const jsQR = require("jsqr");
const { PNG } = require("pngjs");
const tmp = mkdtempSync(resolve("../../target/qr-"));
const server = spawn("../../target/debug/amk-dashboard", ["--offline"], {
  env: {
    ...process.env,
    AMK_DASHBOARD_PORT: "0",
    STUDIO_STATE: tmp,
    AMK_REPO: tmp,
    SKYVEKTOR_REPO: tmp,
    ECC_REPO: tmp,
    STUDIO_REPO: tmp,
    STUDIO_APNS_KEY: "",
    STUDIO_FCM_CREDENTIALS: "",
  },
});
let browser;
try {
  const url = String((await once(server.stdout, "data"))[0]).trim();
  const endpoint = url + "api/v1/pair";
  const headers = {
    "x-amk-dashboard": "1",
    "Content-Type": "application/json",
  };
  const start = (host) =>
    fetch(endpoint, { method: "POST", headers, body: JSON.stringify(host) });
  assert.equal((await fetch(endpoint)).status, 403);
  assert.equal((await start("0.0.0.0")).status, 400);
  browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  await page.goto(url);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  await click("Vincular móvil");
  await page.getByLabel("Dirección local").selectOption("127.0.0.1");
  await click("Generar QR");
  const png = PNG.sync.read(await page.locator(".pair-code").screenshot());
  const code = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  assert.ok(code, "Cannot read rendered QR");
  const invite = JSON.parse(code.data);
  assert.equal(invite.schema, "agent.qr.v1");
  assert.equal(invite.host, "127.0.0.1");
  const ttl = invite.expires - Date.now() / 1000;
  assert.ok(ttl > 0 && ttl <= 120);
  assert.equal((await start(invite.host)).status, 409);
  const ca = new X509Certificate(
    Buffer.from(invite.certificate, "base64"),
  ).toString();
  function send(path, token = invite.token) {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: invite.host,
          port: invite.port,
          path,
          method: path === "/v1/mobile" ? "GET" : "POST",
          headers: { Authorization: "Bearer " + token },
          ca,
          timeout: 6000,
        },
        (res) => {
          let data = "";
          res.on("data", (chunk) => (data += chunk));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              data,
              cache: res.headers["cache-control"],
            }),
          );
        },
      );
      req
        .on("error", reject)
        .on("timeout", () => req.destroy(new Error("timeout")))
        .end();
    });
  }
  assert.equal((await send("/v1/claim", "invalid")).status, 401);
  assert.equal((await send("/v1/mobile")).status, 401);
  const attempts = await Promise.all([send("/v1/claim"), send("/v1/claim")]);
  assert.deepEqual(attempts.map((a) => a.status).sort(), [200, 410]);
  const success = attempts.find((a) => a.status === 200);
  assert.equal(success.cache, "no-store");
  const session = JSON.parse(success.data);
  assert.ok(
    session.token !== invite.token &&
      session.certificate === invite.certificate,
  );
  assert.equal(session.review, false);
  assert.equal((await send("/v1/mobile", session.token)).status, 200);
  assert.equal(
    (await send("/v1/decision/test/approve", session.token)).status,
    403,
  );
  const active = await (await fetch(endpoint, { headers })).json();
  assert.equal(active.state, "connected");
  assert.ok(!active.matrix && !active.token);
  await page.getByText("Invitación canjeada").waitFor();
  await click("Revocar acceso");
  await page.getByText("Generar QR").waitFor();
  await assert.rejects(send("/v1/mobile", session.token), {
    code: /^(ECONNRESET|ECONNREFUSED|EPIPE)$/,
  });
  await click("Generar QR");
  await click("Cancelar invitación");
  await page.getByText("Generar QR").waitFor();
  console.log(
    "QR rendering, TLS, single-use claim, revocation and cancellation passed",
  );
} finally {
  server.kill();
  await browser?.close();
  rmSync(tmp, { recursive: true, force: true });
}
