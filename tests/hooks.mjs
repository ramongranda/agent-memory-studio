import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
  rmSync,
  existsSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "studio-hooks-"));
const binary = resolve("../../target/debug/amk-dashboard");
for (const key of [
  "CODEX_HOME",
  "CLAUDE_CONFIG_DIR",
  "COPILOT_HOME",
  "OPENCODE_CONFIG_DIR",
  "STUDIO_STATE",
])
  process.env[key] = join(dir, key);
process.env.STUDIO_AUTO = "1";
const tasks = join(process.env.STUDIO_STATE, "tasks");
const rows = () =>
  readdirSync(tasks)
    .filter((x) => x.endsWith(".json"))
    .map((name) => {
      const raw = readFileSync(join(tasks, name), "utf8");
      assert(!/private/.test(name + raw));
      const row = JSON.parse(raw);
      if (row.status !== "running")
        assert.deepEqual(Object.keys(row).sort(), [
          "agent",
          "kind",
          "started",
          "status",
          "updated",
        ]);
      return row;
    });
function manage(action, client, success = true) {
  const result = spawnSync(binary, ["hooks", action, client], {
    encoding: "utf8",
  });
  assert.equal(result.status === 0, success, result.stderr);
  return result.stdout;
}
try {
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  const configs = {};
  for (const [client, file] of Object.entries({
    codex: join(process.env.CODEX_HOME, "hooks.json"),
    claude: join(process.env.CLAUDE_CONFIG_DIR, "settings.json"),
    copilot: join(process.env.COPILOT_HOME, "hooks/agent-memory-studio.json"),
    opencode: join(
      process.env.OPENCODE_CONFIG_DIR,
      "plugins/agent-memory-studio.js",
    ),
  })) {
    assert.match(manage("status", client), /absent/);
    manage("install", client);
    assert.match(manage("install", client), /already configured/);
    assert.equal(readFileSync(file, "utf8"), manage("print", client));
    configs[client] = file;
  }
  function emit(client, event, payload, disabled = false) {
    const entry = JSON.parse(readFileSync(configs[client], "utf8")).hooks[
      event
    ][0];
    const result = spawnSync(
      "bash",
      ["-c", entry.bash ?? entry.hooks[0].command],
      {
        input:
          typeof payload === "string"
            ? payload
            : JSON.stringify({
                prompt: "private",
                tool_input: { token: "private" },
                ...payload,
              }),
        env: { ...process.env, STUDIO_AUTO: disabled ? "0" : "1" },
        encoding: "utf8",
      },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "{}");
  }
  const a = { session_id: "private-a", turn_id: "private-1" };
  const b = { ...a, turn_id: "private-2" };
  const codex = (name, value) => emit("codex", name, value);
  codex("UserPromptSubmit", "{");
  codex("UserPromptSubmit", { ...a, prompt: "x".repeat(1048576) });
  codex("UserPromptSubmit", { ...a, parent_agent_id: "sub" });
  codex("UserPromptSubmit", { ...a, agent_id: "private-sub" });
  emit("codex", "UserPromptSubmit", a, true);
  assert(!existsSync(tasks));
  codex("UserPromptSubmit", a);
  codex("UserPromptSubmit", a);
  codex("PostToolUse", a);
  assert.equal(rows().length, 1);
  codex("UserPromptSubmit", b);
  codex("Stop", a);
  assert.deepEqual(
    rows()
      .map((x) => x.status)
      .sort(),
    ["interrupted", "running"],
  );
  emit("claude", "UserPromptSubmit", { session_id: "private-c" });
  emit("copilot", "userPromptSubmitted", { sessionId: "private-d" });
  assert.equal(rows().filter((x) => x.status === "running").length, 3);
  emit("claude", "StopFailure", { session_id: "private-c" });
  emit("copilot", "agentStop", { sessionId: "private-d" });
  codex("Stop", b);
  codex("Stop", b);
  codex("PostToolUse", b);
  assert.deepEqual(
    rows()
      .map((x) => x.status)
      .sort(),
    ["done", "done", "failed", "interrupted"],
  );
  const plugin = await import(pathToFileURL(configs.opencode));
  const { event } = await plugin.default.server();
  const send = (type, status) =>
    event({
      event: {
        type,
        properties: { sessionID: "private-e", status: { type: status } },
      },
    });
  await Promise.all([
    send("session.status", "busy"),
    send("session.status", "retry"),
    send("session.error"),
    send("session.idle"),
  ]);
  await send("session.status", "busy");
  await send("session.status", "idle");
  assert.deepEqual(
    rows()
      .filter((x) => x.agent === "opencode")
      .map((x) => x.status)
      .sort(),
    ["done", "failed"],
  );
  for (const [client, path] of Object.entries(configs)) {
    manage("remove", client);
    assert(!existsSync(path));
    writeFileSync(path, "custom");
    manage("install", client, false);
    manage("remove", client, false);
    assert.equal(readFileSync(path, "utf8"), "custom");
  }
  console.log(
    "Four lifecycle adapters, privacy and settings preservation passed",
  );
} finally {
  rmSync(dir, { recursive: true, force: true });
}
