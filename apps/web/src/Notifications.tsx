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
      id: "memory-" + conflicts.indices.join("-"),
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
  const [read, setRead] = useState<string[]>([]);
  const rows = notices(props);
  const ids = rows.map((row) => row.id);
  const unread = ids.filter((id) => !read.includes(id)).length;
  const key = JSON.stringify(ids);
  useEffect(() => {
    const current: string[] = JSON.parse(key);
    setRead((previous) => previous.filter((id) => current.includes(id)));
  }, [key]);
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
          Las lecturas se conservan hasta recargar el panel.
        </p>
      </dialog>
    </>
  );
}
