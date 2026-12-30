import { createRequire } from "node:module";
const { chromium } = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
)("playwright");
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
mkdirSync("target", { recursive: true });
const tmp = mkdtempSync(resolve("target/integration-"));
const amk = resolve(tmp, "memory");
const sky = resolve(tmp, "orchestrator");
mkdirSync(resolve(amk, "eval/reports"), { recursive: true });
writeFileSync(
  resolve(amk, "eval/reports/paired-latency.json"),
  JSON.stringify({
    paired_latency_ms: Array.from({ length: 300 }, (_, i) => ({
      baseline: { total: 90 + (i % 11) },
      current: { total: 65 + (i % 13) },
    })),
  }),
);
for (const [dir, skill] of [
  [amk, "amk-test"],
  [sky, "skyvektor-test"],
  [resolve(tmp, "ecc"), "ecc-test"],
]) {
  const folder = resolve(dir, "skills", skill);
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    resolve(folder, "SKILL.md"),
    "---\ndescription: Test skill\n---\n",
  );
}
mkdirSync(resolve(tmp, "tasks"));
const now = Math.floor(Date.now() / 1000);
writeFileSync(
  resolve(tmp, "tasks/turn.json"),
  JSON.stringify({
    agent: "claude",
    kind: "turn",
    status: "running",
    started: now - 180,
    updated: now - 121,
    turn: "private",
  }),
);
writeFileSync(
  resolve(tmp, "tasks/test.json"),
  JSON.stringify({
    agent: "codex",
    kind: "build",
    started: now - 5,
    updated: now,
    status: "done",
    args: "private",
  }),
);
writeFileSync(
  resolve(tmp, "devops.json"),
  JSON.stringify({ checks: [{ status: "ok", detail: "private" }] }),
);
for (const i of [1, 2])
  writeFileSync(
    resolve(tmp, "tasks/memory-" + i + ".json"),
    JSON.stringify({
      agent: "local",
      kind: "memory-sync",
      started: now - 210,
      updated: now - 190 - i,
      status: "failed",
      args: "private",
    }),
  );
const isolated = {
  CODEX_HOME: resolve(tmp, "codex"),
  CLAUDE_CONFIG_DIR: resolve(tmp, "claude"),
  COPILOT_HOME: resolve(tmp, "copilot"),
  OPENCODE_CONFIG_DIR: resolve(tmp, "opencode"),
  PATH: resolve(tmp, "bin"),
};
mkdirSync(isolated.PATH);
writeFileSync(
  resolve(isolated.PATH, "codex"),
  '#!/bin/sh\necho called > "$CODEX_HOME/../invoked"\n',
  { mode: 0o700 },
);
mkdirSync(isolated.CLAUDE_CONFIG_DIR);
writeFileSync(
  resolve(isolated.CLAUDE_CONFIG_DIR, "settings.json"),
  '{"private":"secret"}',
);
execFileSync(
  "../../target/debug/amk-dashboard",
  ["hooks", "install", "codex"],
  { env: { ...process.env, ...isolated } },
);
const server = spawn("../../target/debug/amk-dashboard", ["--offline"], {
  env: {
    ...process.env,
    ...isolated,
    AMK_DASHBOARD_PORT: "0",
    AMK_REPO: amk,
    SKYVEKTOR_REPO: sky,
    STUDIO_STATE: tmp,
    ECC_REPO: resolve(tmp, "ecc"),
    STUDIO_REPO: resolve(tmp, "studio"),
    STUDIO_DEVOPS_REPORT: resolve(tmp, "devops.json"),
  },
});
let browser;
try {
  const [line] = await once(server.stdout, "data");
  const url = line.toString().trim();
  const errors = [];
  assert.equal((await fetch(url + "api/v1/live")).status, 403);
  const live = await (
    await fetch(url + "api/v1/live", { headers: { "x-amk-dashboard": "1" } })
  ).json();
  assert.equal(live.alerts.length, 2);
  assert.equal(live.alerts[0].count, 2);
  assert.equal(live.alerts[0].kind, "memory-sync");
  assert.equal(live.signals.codex, undefined);
  assert.equal(live.signals.claude.status, "silent");
  assert.equal((await fetch(url + "api/v1/agents")).status, 403);
  const diag = await (
    await fetch(url + "api/v1/agents", { headers: { "x-amk-dashboard": "1" } })
  ).json();
  assert.equal(diag.schema, "agent.diagnostics.v1");
  assert.deepEqual(diag.clients.codex, {
    detected: true,
    settings: "configured",
    permission: "unknown",
  });
  assert.equal(diag.clients.claude.settings, "different");
  assert.equal(diag.clients.copilot.settings, "absent");
  assert(!JSON.stringify(diag).includes(tmp));
  assert(!JSON.stringify(diag).includes("secret"));
  assert(!existsSync(resolve(tmp, "invoked")));
  assert.equal(live.schema, "agent.live.v1");
  assert.equal(live.sources.devops.checks.ok, 1);
  assert.equal(live.tasks[0].status, "done");
  assert.equal(live.tasks[1].status, "silent");
  assert(!JSON.stringify(live).includes("private"));
  assert.equal((await fetch(url + "api/overview")).status, 403);
  assert.equal(
    (
      await fetch(url + "api/overview", {
        headers: { "x-amk-dashboard": "1", origin: "https://invalid.example" },
      })
    ).status,
    403,
  );
  const mobileResponse = await fetch(url + "movil.json");
  assert.equal(mobileResponse.status, 200);
  assert.match(
    mobileResponse.headers.get("content-disposition"),
    /AMK-movil\.json/,
  );
  const mobile = await mobileResponse.json();
  const sample = JSON.parse(
    readFileSync("../../contracts/mobile-v1/example.json", "utf8"),
  );
  assert.deepEqual(Object.keys(mobile).sort(), ["at", "schema", "sections"]);
  assert.equal(mobile.schema, "amk.mobile.v1");
  assert.equal(mobile.schema, sample.schema);
  assert.deepEqual(
    mobile.sections.map((page) => page.id),
    sample.sections.map((page) => page.id),
  );
  for (const section of mobile.sections) {
    assert.deepEqual(Object.keys(section).sort(), [
      "id",
      "rows",
      "source",
      "title",
    ]);
    for (const row of section.rows) {
      assert.deepEqual(Object.keys(row).sort(), ["detail", "label", "percent"]);
      assert.ok(
        row.percent === null ||
          (Number.isInteger(row.percent) &&
            row.percent >= 0 &&
            row.percent <= 100),
      );
    }
  }
  browser = await chromium.launch();
  const p = await browser.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  await p.goto(url);
  await p.waitForSelector(".metric");
  await p.addScriptTag({
    content: readFileSync("node_modules/axe-core/axe.min.js", "utf8"),
  });
  const pages = await p
    .locator("nav a")
    .evaluateAll((links) => links.map((el) => el.hash));
  assert.equal(pages.length, 8);
  const notices = p.getByRole("dialog", { name: "Notificaciones" });
  await p.getByRole("button", { name: "Notificaciones · 2 sin leer" }).click();
  await notices
    .getByRole("heading", { name: "Claude Code sin señal" })
    .waitFor();
  assert.deepEqual(
    await p.evaluate(async () =>
      (
        await axe.run(document, {
          runOnly: {
            type: "tag",
            values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
          },
        })
      ).violations.map((v) => v.id),
    ),
    [],
  );
  await notices.getByText(/2 casos/).waitFor();
  await notices
    .getByRole("heading", { name: "Fallo · Sincronización de memoria" })
    .waitFor();
  await notices.getByText("Marcar como leída", { exact: true }).first().click();
  await notices.getByText("Marcar como no leída", { exact: true }).click();
  await notices.getByText("Marcar todas como leídas").click();
  await notices.getByText("Preferencias de avisos").click();
  await notices.getByLabel("Desde").selectOption("21");
  await p.keyboard.press("Escape");
  await p
    .getByRole("button", { name: "Notificaciones · 0 sin leer" })
    .waitFor();
  await p.locator('nav a[href="#skills"]').click();
  await p.getByLabel("Proyecto", { exact: true }).selectOption("ECC");
  await p.getByText("ecc-test · ECC", { exact: false }).click();
  await p.getByRole("button", { name: "Añadir a favoritas" }).click();
  await p.getByRole("button", { name: "Solo favoritas", exact: false }).click();
  await p.getByText("1 resultado").waitFor();
  await p.route("**/api/overview", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.notes = [
      { kind: "managed", name: "Primera" },
      { kind: "legacy", name: "Segunda" },
    ];
    json.conflicts = { indices: [1], scanned: 2 };
    json.edges = [[0, 1]];
    await route.fulfill({ response, json });
  });
  await p.goto(url + "#memoria");
  await p.reload();
  await p.getByRole("button", { name: "Notificaciones · 1 sin leer" }).click();
  await notices
    .getByRole("heading", { name: "Posible conflicto de memoria" })
    .waitFor();
  assert.equal(await notices.getByLabel("Desde").inputValue(), "21");
  await notices.getByText("Historial local · 3").waitFor();
  await p.setViewportSize({ width: 320, height: 700 });
  assert(await notices.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await notices.screenshot({ path: "target/screens/notifications.png" });
  await notices.getByText("Revisar memoria").click();
  await p.locator(".conflict-label").first().waitFor();
  await p.setViewportSize({ width: 1280, height: 900 });
  await p.getByLabel("Centrar grafo").selectOption("0");
  await p.locator(".branches button").filter({ hasText: "Destino" }).click();
  await p.locator(".branches button").filter({ hasText: "Origen" }).waitFor();
  await p.unroute("**/api/overview");
  await p.goto(url);
  await p.reload();
  await p.waitForSelector(".metric");
  await p.addScriptTag({
    content: readFileSync("node_modules/axe-core/axe.min.js", "utf8"),
  });
  const css = readFileSync("src/style.css", "utf8");
  for (const [, value] of css.matchAll(
    /(?:^|\s)(?:gap|(?:margin|padding)(?:-[a-z-]+)?):\s*([^;]+);/gm,
  )) {
    assert.doesNotMatch(
      value,
      /[0-9](px|rem|em|vh|vw)/,
      "Raw spacing outside shared scale",
    );
  }
  await p.locator(".legend button").first().click();
  assert.equal(await p.locator(".graph polyline").count(), 1);
  await p.locator(".legend button").first().click();
  assert.equal(await p.locator(".graph polyline").count(), 2);
  await p.locator(".large summary").first().click();
  assert.equal(await p.locator(".large tbody tr").count(), 20);
  await p.locator(".large summary").first().click();
  await p.locator('nav a[href="#agentes"]').click();
  await p.getByText("codex · Compilación").waitFor();
  await p.getByText("Autorización sin comprobar").waitFor();
  await p.getByText("Qué hacer con Codex").click();
  await p.getByText("/hooks", { exact: true }).waitFor();
  await p.getByText("Qué hacer con GitHub Copilot CLI").click();
  await p.getByText("amk-dashboard hooks install copilot").waitFor();
  await p.route("**/api/v1/agents", (route) => route.abort(), { times: 1 });
  await p.getByRole("button", { name: "Comprobar de nuevo" }).click();
  await p.getByText(/No se pudo consultar la configuración/).waitFor();
  await p.getByRole("button", { name: "Comprobar de nuevo" }).click();
  await p.getByText("Autorización sin comprobar").waitFor();
  await p.getByLabel("Filtrar tareas por estado").selectOption("silent");
  await p.getByText("claude · Turno automático").waitFor();
  assert.equal(await p.getByText("codex · Compilación").count(), 0);
  await p.getByLabel("Filtrar tareas por estado").selectOption("running");
  await p.getByText("Sin tareas con ese estado.").waitFor();
  await p.getByLabel("Filtrar tareas por estado").selectOption("");
  mkdirSync("target/screens", { recursive: true });
  for (const width of [1440, 1024, 768, 390, 320]) {
    await p.setViewportSize({ width, height: 900 });
    for (const hash of pages) {
      await p.evaluate((hash) => (location.hash = hash), hash);
      await p.waitForFunction(
        (hash) => document.querySelector("nav [aria-current]").hash === hash,
        hash,
      );
      const misaligned = await p.evaluate(() => {
        const heading = document
          .querySelector("main .heading")
          .getBoundingClientRect();
        return Array.from(document.querySelectorAll("main > .card")).some(
          (el) => {
            const rect = el.getBoundingClientRect();
            return (
              Math.abs(rect.left - heading.left) > 1 ||
              Math.abs(rect.right - heading.right) > 1
            );
          },
        );
      });
      if (misaligned) errors.push([width, hash, "misaligned panel"]);
      const bad = await p.evaluate(() =>
        Array.from(
          document.querySelectorAll(
            "main,header,.metric,.card,button,a,summary,.legend",
          ),
        )
          .filter(
            (el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1,
          )
          .map((el) => el.className || el.textContent.slice(0, 20)),
      );
      if (bad.length) errors.push([width, hash, bad]);
      if (width === 1440 || width === 768 || width === 390) {
        const issues = await p.evaluate(async () =>
          (
            await axe.run(document, {
              runOnly: {
                type: "tag",
                values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
              },
            })
          ).violations.map((v) => [
            v.id,
            v.nodes.slice(0, 2).map((n) => n.target),
          ]),
        );
        if (issues.length) errors.push([width, hash, issues]);
      }
      await p.screenshot({
        path: "target/screens/" + width + hash + ".png",
        fullPage: true,
      });
    }
    if (width === 1440) await p.getByLabel("Usar tema oscuro").click();
    if (width === 768) await p.getByLabel("Usar tema claro").click();
  }
  await p.setViewportSize({ width: 768, height: 960 });
  await p.evaluate(() => (document.documentElement.style.fontSize = "200%"));
  for (const hash of pages) {
    await p.evaluate((hash) => (location.hash = hash), hash);
    await p.waitForFunction(
      (hash) => document.querySelector("nav [aria-current]").hash === hash,
      hash,
    );
    if (
      await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)
    )
      errors.push(["200%", hash]);
  }
  await p.evaluate(() => (document.documentElement.style.fontSize = ""));
  await p.setViewportSize({ width: 390, height: 844 });
  await p.getByLabel("Abrir menú").click();
  await p.keyboard.press("Escape");
  await p.locator("nav").waitFor({ state: "hidden" });
  await p.getByLabel("Abrir menú").click();
  await p.locator('nav a[href="#skills"]').click();
  await p
    .locator('input[aria-label="Buscar por nombre o descripción"]')
    .fill("no-such-skill");
  await p.getByText("No hay coincidencias.", { exact: false }).waitFor();
  await p.keyboard.press("Control+k");
  await p.locator("dialog input").fill("SkyVektor");
  await p.locator('dialog a[href="#skyvektor"]').click();
  await p.getByRole("heading", { level: 1, name: "SkyVektor" }).waitFor();
  if (await p.locator("main select").count())
    await p.locator("main select").selectOption("C");
  // Simulate the Wry host without sending actual OS notifications.
  const native = await browser.newPage();
  await native.addInitScript(() => {
    window.studioAlerts = JSON.stringify({
      preferences: { mode: "failures", start: 0, end: 0 },
      read: [],
      history: [],
    });
    window.hostEvents = [];
    window.ipc = { postMessage: (s) => window.hostEvents.push(s) };
  });
  let incident = 0;
  await native.route("**/api/v1/live", async (route) => {
    const json = {
      ...live,
      alerts:
        incident === 0
          ? []
          : [
              {
                ...live.alerts[0],
                status: incident === 1 ? "interrupted" : "failed",
              },
            ],
    };
    await route.fulfill({ json });
  });
  await native.goto(url);
  await native.waitForSelector(".metric");
  await native.getByRole("button", { name: /Notificaciones/ }).click();
  await native.getByText("Sin avisos en los datos disponibles.").waitFor();
  incident = 1;
  await native
    .getByRole("heading", { name: /Seguimiento interrumpido/ })
    .waitFor();
  assert.equal(
    await native.evaluate(
      () => window.hostEvents.filter((e) => e.startsWith("alert:")).length,
    ),
    0,
  );
  incident = 2;
  await native.waitForFunction(() =>
    window.hostEvents.includes("alert:failure"),
  );
  await native.getByText("Historial local · 2").click();
  await native.getByText("Borrar historial").click();
  await native.getByText("Historial local · 0").waitFor();
  assert.equal(
    await native.evaluate(
      () => window.hostEvents.filter((e) => e.startsWith("alert:")).length,
    ),
    1,
  );
  await native.close();
  const file = resolve("target/screens/offline.html");
  const response = await fetch(url + "informe.html");
  assert.ok(response.ok);
  writeFileSync(file, await response.text());
  await p.context().setOffline(true);
  await p.goto(pathToFileURL(file).href);
  await p.waitForSelector(".metric");
  assert.equal(await p.locator("a[download]").count(), 0);
  const portable = await p.evaluate(() =>
    JSON.parse(document.querySelector("meta[name=amk]").content),
  );
  assert.deepEqual(
    portable.skills.map((s) => s.name),
    ["amk-test", "skyvektor-test"],
  );
  assert.equal(portable.notes, null);
  assert.equal(portable.conflicts, null);
  assert.equal(await p.locator(".bell").count(), 0);
  assert.equal(portable.counts, null);
  assert.equal(portable.patterns, undefined);
  assert.deepEqual(errors, []);
  console.log(
    "PASS 8 routes, 5 widths, axe, navigation, keyboard, filters, offline report and origin checks",
  );
} finally {
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
  await browser?.close();
}
