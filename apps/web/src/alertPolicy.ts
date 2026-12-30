export type Preferences = {
  mode: "off" | "failures" | "all";
  start: number;
  end: number;
};
export type SavedAlert = { id: string; title: string; at: number };
export type AlertData = {
  preferences: Preferences;
  history: SavedAlert[];
  read: string[];
};
const storageKey = "studio.alerts.v1";
const host = window as Window & {
  studioAlerts?: string;
  ipc?: { postMessage: (message: string) => void };
};
export const desktop = typeof host.studioAlerts === "string" && !!host.ipc;

export function loadAlerts(): AlertData {
  const empty: AlertData = {
    preferences: { mode: "off", start: 22, end: 7 },
    history: [],
    read: [],
  };
  try {
    const value = JSON.parse(
      (desktop ? host.studioAlerts : localStorage.getItem(storageKey)) ||
        "null",
    );
    if (!value) return empty;
    const { mode, start, end } = value.preferences;
    if (
      !["off", "failures", "all"].includes(mode) ||
      ![start, end].every(
        (hour) => Number.isInteger(hour) && hour >= 0 && hour < 24,
      )
    )
      return empty;
    if (!Array.isArray(value.history) || !Array.isArray(value.read))
      return empty;
    const history = value.history
      .filter(
        (row: SavedAlert) =>
          row &&
          typeof row.title === "string" &&
          typeof row.id === "string" &&
          Number.isSafeInteger(row.at),
      )
      .slice(0, 100);
    return {
      preferences: { mode, start, end },
      history,
      read: value.read
        .filter((id: unknown) => typeof id === "string")
        .slice(0, 128),
    };
  } catch {
    return empty;
  }
}
export function saveAlerts(data: AlertData) {
  const raw = JSON.stringify(data);
  if (desktop) host.ipc!.postMessage("save:" + raw);
  else localStorage.setItem(storageKey, raw);
}
export function permitted(p: Preferences, hour: number, failed: boolean) {
  const quiet =
    p.start <= p.end
      ? hour >= p.start && hour < p.end
      : hour >= p.start || hour < p.end;
  return !quiet && (p.mode === "all" || (p.mode === "failures" && failed));
}
export async function permission() {
  if (desktop) return true;
  return (
    "Notification" in window &&
    (await Notification.requestPermission()) === "granted"
  );
}
export function deliver(failed: boolean) {
  if (desktop)
    host.ipc!.postMessage(failed ? "alert:failure" : "alert:warning");
  else if ("Notification" in window && Notification.permission === "granted") {
    new Notification("Agent Memory Studio", {
      body: failed
        ? "Hay nuevos fallos. Revisa las notificaciones de Studio."
        : "Hay nuevos avisos. Revisa las notificaciones de Studio.",
      tag: "studio-activity",
    });
  } else throw Error();
}
