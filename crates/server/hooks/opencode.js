// Agent Memory Studio. Only the opaque session key crosses the process boundary.
import { spawn } from "node:child_process";
const binary = __STUDIO_BINARY__;

export default {
  id: "agent-memory-studio",
  async server() {
    let queue = Promise.resolve();
    return {
      async event({ event }) {
        const { sessionID, status } = event.properties ?? {};
        if (
          typeof sessionID !== "string" ||
          !sessionID ||
          sessionID.length > 512
        )
          return;
        let action;
        if (event.type === "session.status") {
          if (status?.type === "busy" || status?.type === "retry")
            action = "busy";
          if (status?.type === "idle") action = "stop";
        }
        if (event.type === "session.idle") action = "stop";
        if (event.type === "session.error") action = "fail";
        if (!action) return;
        queue = queue
          .then(
            () =>
              new Promise((resolve) => {
                const child = spawn(binary, ["event", "opencode", action], {
                  stdio: ["pipe", "ignore", "ignore"],
                  windowsHide: true,
                  timeout: 1500,
                });
                child.on("error", resolve);
                child.on("close", resolve);
                child.stdin.on("error", () => {});
                child.stdin.end(JSON.stringify({ sessionID }));
              }),
          )
          .catch(() => {});
        await queue;
      },
    };
  },
};
