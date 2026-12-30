import {
  loadAlerts,
  saveAlerts,
  permission,
  deliver,
  permitted,
  type Preferences,
} from "./alertPolicy";
import { useEffect, useRef, useState } from "react";
import {
  Bell,
  X,
  CircleCheck,
  TriangleAlert,
  Radio,
  Database,
} from "lucide-react";

export type Incident = {
  agent: string;
  kind: string;
  status: "failed" | "interrupted" | "silent";
  updated: number;
  count: number;
};
type Props = {
  incidents?: Incident[];
  stale: boolean;
  conflicts: { indices: number[]; scanned: number } | null;
  total: number;
  memoryAt?: number;
  date: (timestamp: number) => string;
  kinds: Record<string, string>;
  clients: Record<string, string>;
};
function notices({
  incidents,
  conflicts,
  memoryAt,
  date,
  kinds,
  clients,
}: Props) {
  const rows = (incidents ?? []).map(
    ({ agent, kind, status, updated, count }) => {
      const silent = status === "silent";
      const memory = kind === "memory-sync";
      const message = silent
        ? "Sin señal"
        : status === "failed"
          ? "Fallo"
          : "Seguimiento interrumpido";
      const client = clients[agent] ?? "Local";
      return {
        at: updated,
        failed: status === "failed",
        id: [agent, kind, status, updated].join("-"),
        title: silent ? client + " sin señal" : message + " · " + kinds[kind],
        detail: [
          silent ? "Última señal" : client,
          date(updated),
          count > 1 ? count + " casos" : "",
        ]
          .filter(Boolean)
          .join(" · "),
        help: silent
          ? "Han pasado más de dos minutos sin eventos. Comprueba el cliente antes de reiniciar un turno."
          : status === "interrupted"
            ? "El seguimiento se detuvo. Comprueba si la tarea sigue en ejecución."
            : memory
              ? "Revisa la herramienta de sincronización y compara ambas copias antes de repetir la operación."
              : "Revisa el resultado en el cliente que ejecutó la tarea.",
        icon: silent ? Radio : TriangleAlert,
        route: "agentes",
        link: "Ver actividad",
      };
    },
  );
  if (conflicts?.indices.length && memoryAt)
    rows.unshift({
      at: memoryAt,
      failed: false,
      id: "memory-" + conflicts.indices.length,
      title: "Posible conflicto de memoria",
      detail:
        conflicts.indices.length +
        (conflicts.indices.length === 1
          ? " nota para revisar"
          : " notas para revisar") +
        " · " +
        date(memoryAt),
      help: "Se encontraron copias de conflicto o marcas de fusión. Compara las versiones antes de sincronizar y actualiza los datos después.",
      icon: Database,
      route: "memoria",
      link: "Revisar memoria",
    });
  return rows;
}

export function Notifications(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [initial] = useState(loadAlerts);
  const [read, setRead] = useState(initial.read);
  const [preferences, configure] = useState(initial.preferences);
  const [history, archive] = useState(initial.history);
  const [problem, setProblem] = useState("");
  const previous = useRef<Set<string> | null>(null);
  const rows = notices(props);
  const ids = rows.map((row) => row.id);
  const unread = ids.filter((id) => !read.includes(id)).length;
  const key = JSON.stringify(ids);
  const ready = !!props.incidents && !!props.memoryAt && !props.stale;
  useEffect(() => {
    try {
      saveAlerts({ preferences, history, read });
    } catch {
      setProblem("No se pudieron guardar los avisos en este dispositivo.");
    }
  }, [preferences, history, read]);
  useEffect(() => {
    if (!ready) return;
    const last = previous.current;
    previous.current = new Set(ids);
    const fresh = rows.filter(
      (row) =>
        !last?.has(row.id) && !history.some((item) => item.id === row.id),
    );
    setRead((old) => old.filter((id) => ids.includes(id)));
    if (!fresh.length) return;
    archive((old) =>
      [...fresh.map(({ id, title, at }) => ({ id, title, at })), ...old]
        .sort((a, b) => b.at - a.at)
        .slice(0, 100),
    );
    if (!last) return;
    const failed = fresh.some((row) => row.failed);
    if (permitted(preferences, new Date().getHours(), failed)) {
      try {
        deliver(failed);
      } catch {
        setProblem("Comprueba los permisos de notificaciones del sistema.");
      }
    }
  }, [key, ready]);
  async function choose(mode: Preferences["mode"]) {
    setProblem("");
    if (mode !== "off") {
      let allowed = false;
      try {
        allowed = await permission();
      } catch {}
      if (!allowed) {
        setProblem("Permiso no disponible. Revisa los ajustes del navegador.");
        mode = "off";
      }
    }
    configure((old) => ({ ...old, mode }));
  }
  useEffect(() => {
    const close = () => dialog.current?.close();
    addEventListener("hashchange", close);
    return () => removeEventListener("hashchange", close);
  }, []);
  return (
    <>
      <button
        className="icon bell"
        aria-label={"Notificaciones · " + unread + " sin leer"}
        aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}
      >
        <Bell aria-hidden="true" />
        {unread > 0 && (
          <span aria-hidden="true">{unread > 9 ? "9+" : unread}</span>
        )}
      </button>
      <dialog className="notices" ref={dialog} aria-labelledby="notice-title">
        <div className="row">
          <h2 id="notice-title">Notificaciones</h2>
          <button
            className="icon end"
            aria-label="Cerrar notificaciones"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        <div className="activity-controls">
          <p role="status">{unread} sin leer · Últimas 24 h de actividad</p>
          {unread > 0 && (
            <button className="jump" onClick={() => setRead(ids)}>
              Marcar todas como leídas
            </button>
          )}
        </div>
        <details className="entry alert-settings">
          <summary>Preferencias de avisos</summary>
          <label>
            Prioridad
            <select
              value={preferences.mode}
              onChange={(e) => choose(e.target.value as Preferences["mode"])}
            >
              <option value="off">Desactivados</option>
              <option value="failures">Solo fallos</option>
              <option value="all">Todos los avisos</option>
            </select>
          </label>
          <p>
            Silencio en horario local. Elige la misma hora para desactivarlo.
          </p>
          {(["start", "end"] as const).map((field) => (
            <label key={field}>
              {field === "start" ? "Desde" : "Hasta"}
              <select
                value={preferences[field]}
                onChange={(e) =>
                  configure({ ...preferences, [field]: Number(e.target.value) })
                }
              >
                {Array.from({ length: 24 }, (_, hour) => (
                  <option key={hour} value={hour}>
                    {String(hour).padStart(2, "0")}:00
                  </option>
                ))}
              </select>
            </label>
          ))}
          <small>
            Los avisos del sistema requieren que el panel esté abierto.
          </small>
        </details>
        {problem && <p role="alert">{problem}</p>}
        <details className="entry">
          <summary>Historial local · {history.length}</summary>
          {history.length > 0 && (
            <button className="jump" onClick={() => archive([])}>
              Borrar historial
            </button>
          )}
          {history.map((item) => (
            <p className="entry" key={item.id}>
              {item.title} · {props.date(item.at)}
            </p>
          ))}
        </details>
        {props.stale ? (
          <p role="alert">
            Sin conexión. La actividad puede estar desactualizada.
          </p>
        ) : !props.incidents ? (
          <p>Consultando actividad…</p>
        ) : !rows.length ? (
          <p className="row entry">
            <CircleCheck aria-hidden="true" />
            Sin avisos en los datos disponibles.
          </p>
        ) : null}
        {rows.map(({ id, title, detail, help, icon: Icon, route, link }) => {
          const seen = read.includes(id);
          return (
            <article className="entry notice" key={id}>
              <h3 className="row">
                <Icon size={20} aria-hidden="true" />
                {title}
              </h3>
              <small>
                {seen ? "Leída" : "Nueva"} · {detail}
              </small>
              <p>{help}</p>
              <div className="activity-controls">
                <a
                  className="jump"
                  href={"#" + route}
                  onClick={() => {
                    dialog.current?.close();
                    setRead((old) => (old.includes(id) ? old : [...old, id]));
                  }}
                >
                  {link}
                </a>
                <button
                  className="jump"
                  onClick={() =>
                    setRead((old) =>
                      seen ? old.filter((item) => item !== id) : [...old, id],
                    )
                  }
                >
                  {seen ? "Marcar como no leída" : "Marcar como leída"}
                </button>
              </div>
            </article>
          );
        })}
        <p className="entry muted">
          {props.conflicts == null
            ? "Comprobación de conflictos no disponible. Revisa el inventario de AMK y STUDIO_VAULT."
            : props.conflicts.scanned +
              " de " +
              props.total +
              " notas comprobadas · " +
              props.date(props.memoryAt!)}{" "}
          Se conservan hasta 100 avisos en este dispositivo.
        </p>
      </dialog>
    </>
  );
}
