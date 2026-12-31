import { PairMobile } from "./PairMobile";
import { Notifications, type Incident } from "./Notifications";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import {
  LayoutDashboard,
  Database,
  Blocks,
  Lightbulb,
  Bot,
  Orbit,
  ChartNoAxesCombined,
  ShieldCheck,
  ArrowUpRight,
  ChevronRight,
  Layers,
  Download,
  RefreshCw,
  Monitor,
  Info,
  CircleCheck,
  FileText,
  Search,
  Menu,
  X,
  Moon,
  Sun,
  ArrowRight,
  HardDrive,
  type LucideIcon,
} from "lucide-react";
import "./style.css";

const pages = [
  ["Resumen", LayoutDashboard],
  ["Memoria", Database],
  ["Skills", Blocks],
  ["Aprendizaje", Lightbulb],
  ["Agentes", Bot],
  ["SkyVektor", Orbit],
  ["Evaluaciones", ChartNoAxesCombined],
  ["Gobernanza", ShieldCheck],
] as const;
const routes = [
  "resumen",
  "memoria",
  "skills",
  "aprendizaje",
  "agentes",
  "skyvektor",
  "evaluaciones",
  "gobernanza",
];
const info = [
  "Vista general del espacio de trabajo",
  "Inventario del proyecto y resultados del piloto de AMK.",
  "Busca instrucciones por proyecto y guarda tus favoritas.",
  "Procedimientos recurrentes pendientes de revisión humana.",
  "Actividad registrada y resultados de pruebas por cliente.",
  "Compara estrategias sobre los mismos escenarios simulados.",
  "Resultados sintéticos y comparación histórica de latencia.",
  "Hallazgos de la última auditoría de skills.",
];
type Run = { arm: string; ok: boolean; ms: number; checks: number };
type Client = { status: string; passed: number; total: number };
type Data = {
  conflicts: { indices: number[]; scanned: number } | null;
  edges: [number, number][] | null;
  at: number;
  modified: number | null;
  skills: { name: string; description: string }[];
  notes: null | { name: string; kind: string }[];
  counts: Record<string, number> | null;
  latency: number[][];
  runs: Run[];
  report: null | { clients: Record<string, Client>; findings: string[][] };
};
type Candidate = {
  context: string;
  steps: string[];
  support: number;
  review_existing: string[];
};
const meta = document.querySelector<HTMLMetaElement>("meta[name=amk]")!.content;
const portable = meta !== "local";
const format = (n: number) =>
  n.toLocaleString("es-ES", { maximumFractionDigits: 1 });
const date = (t: number) =>
  new Date(t * 1000).toLocaleString("es-ES", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const median = (x: number[]) => {
  const a = [...x].sort((a, b) => a - b);
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
};
async function request(path: string) {
  const r = await fetch("/api/" + path, {
    headers: { "x-amk-dashboard": "1" },
  });
  if (!r.ok) throw Error();
  return r.json();
}
function link(i: number) {
  return "#" + routes[i];
}
function Card({
  title,
  children,
  wide = "",
  action,
}: {
  title: string;
  children: ReactNode;
  wide?: string;
  action?: ReactNode;
}) {
  return (
    <section className={"card " + wide}>
      <div className="cardhead">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
function Jump({ i, label = "Ver detalle" }: { i: number; label?: string }) {
  return (
    <a className="jump" href={link(i)} aria-label={label + " · " + pages[i][0]}>
      {label}
      <ArrowRight size={16} />
    </a>
  );
}
function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
function Evidence({ children }: { children: ReactNode }) {
  return (
    <details className="evidence">
      <summary>
        <Info size={16} />
        Ficha de evidencia
      </summary>
      <p>{children}</p>
    </details>
  );
}
function Metric({
  icon: Icon,
  label,
  value,
  detail,
  i,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
  i: number;
  tone: string;
}) {
  return (
    <a className={"metric card " + tone} href={link(i)}>
      <div className="row">
        <span className="tile">
          <Icon />
        </span>
        <span>{label}</span>
        <ArrowUpRight className="end" size={18} />
      </div>
      <strong>{value}</strong>
      <span className="muted">{detail}</span>
    </a>
  );
}
function Chart({ data }: { data: number[][] }) {
  const [show, set] = useState(0);
  const [point, hover] = useState<number | null>(null);
  if (!data.length) return <Empty>No hay informe de latencia.</Empty>;
  const values = [0, 1].map((k) =>
    Array.from({ length: Math.ceil(data.length / 15) }, (_, i) =>
      median(data.slice(i * 15, i * 15 + 15).map((r) => r[k])),
    ),
  );
  const count = values[0].length;
  const low = Math.floor((Math.min(...values.flat()) - 1) / 4) * 4;
  const step = Math.max(
    1,
    Math.ceil((Math.max(...values.flat()) - low + 1) / 4),
  );
  const x = (i: number) => (i * 600) / Math.max(1, count - 1);
  const y = (n: number) => 180 - ((n - low) * 45) / step;
  const ids = ["Referencia", "Candidata"];
  return (
    <>
      <div className="legend" role="group" aria-label="Series de latencia">
        {ids.map((s, k) => (
          <button
            key={s}
            aria-pressed={show === 0 || show === k + 1}
            onClick={() => set(show === 0 ? 2 - k : 0)}
          >
            <i className={"dot series" + k} />
            {s}
          </button>
        ))}
        <span className="end muted">ms</span>
      </div>
      <div className="plot" onPointerLeave={() => hover(null)}>
        <div className="axis">
          {[4, 3, 2, 1, 0].map((n) => (
            <span key={n}>{low + n * step}</span>
          ))}
        </div>
        <div
          className="graph"
          onPointerMove={(e) => {
            const b = e.currentTarget.getBoundingClientRect();
            hover(
              Math.max(
                0,
                Math.min(
                  count - 1,
                  Math.round(((e.clientX - b.left) * (count - 1)) / b.width),
                ),
              ),
            );
          }}
        >
          <svg
            viewBox="0 0 600 180"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {[0, 45, 90, 135, 180].map((v) => (
              <path
                key={v}
                d={"M0 " + v + " H600"}
                stroke="var(--line)"
                strokeDasharray={v === 180 ? "" : "4 4"}
              />
            ))}
            {values.map((a, k) =>
              show === 0 || show === k + 1 ? (
                <g key={k}>
                  <polyline
                    vectorEffect="non-scaling-stroke"
                    fill="none"
                    stroke={"var(--series" + k + ")"}
                    strokeDasharray={k === 0 ? "7 4" : undefined}
                    strokeWidth="3"
                    strokeLinejoin="round"
                    points={a.map((v, i) => x(i) + "," + y(v)).join(" ")}
                  />
                  {a.map((v, i) => (
                    <circle
                      key={i}
                      cx={x(i)}
                      cy={y(v)}
                      r={point === i ? 5 : 3}
                      fill={"var(--series" + k + ")"}
                    />
                  ))}
                </g>
              ) : null,
            )}
            {point !== null && (
              <path
                d={"M" + x(point) + " 0 v180"}
                stroke="currentColor"
                strokeDasharray="3 4"
              />
            )}
          </svg>
          <div className="ticks">
            {Array.from(
              new Set([
                1,
                ...Array.from({ length: 4 }, (_, i) =>
                  Math.ceil(((i + 1) * count) / 4),
                ),
              ]),
            ).map((i) => (
              <span key={i} style={{ left: x(i - 1) / 6 + "%" }}>
                {i}
              </span>
            ))}
          </div>
          {point !== null && (
            <div
              className="tip"
              style={point < count / 2 ? { right: 0 } : { left: 0 }}
            >
              Lote {point + 1}
              {ids.map((s, k) => (
                <div key={s}>
                  {s} · {format(values[k][point])} ms
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      <details>
        <summary>Mediana por lote · {data.length} consultas</summary>
        <div className="scroll">
          <table>
            <caption>
              Latencia desde el inicio hasta la respuesta, en milisegundos
            </caption>
            <thead>
              <tr>
                <th>Lote</th>
                {ids.map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {values[0].map((n, i) => (
                <tr key={i}>
                  <th>{i + 1}</th>
                  <td>{format(n)}</td>
                  <td>{format(values[1][i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
function Agents({ d }: { d: Data }) {
  return (
    <div className="agents">
      {["Codex", "Copilot", "OpenCode"].map((name, k) => {
        const c = d.report?.clients[name.toLowerCase()];
        const ok = c?.status === "measured";
        const Icon = [Blocks, Bot, Monitor][k];
        return (
          <div key={name} className="agent">
            <div className="row">
              <Icon size={20} />
              <b>{name}</b>
              <span className="end">
                {ok ? c.passed + " / " + c.total : c ? "Caducada" : "Sin medir"}
              </span>
            </div>
            {ok ? (
              <progress aria-label={name} value={c.passed} max={c.total} />
            ) : (
              <div className="track" />
            )}
          </div>
        );
      })}
    </div>
  );
}
function Skills({ d }: { d: Data }) {
  const [filter, set] = useState("");
  const [project, select] = useState("");
  type Skill = {
    name: string;
    description: string;
    project: string;
    copies: { client: string; matches: boolean }[];
  };
  const [catalog, update] = useState<Skill[] | null>(null);
  const [saved, save] = useState<string[]>(() => {
    try {
      const a = JSON.parse(localStorage.getItem("studio.skills") || "[]");
      return Array.isArray(a) ? a : [];
    } catch {
      return [];
    }
  });
  const [favorites, only] = useState(false);
  useEffect(() => {
    let active = true;
    if (!portable)
      request("v1/skills")
        .then((v) => {
          if (active) update(v);
        })
        .catch(() => {
          if (active) update([]);
        });
    return () => {
      active = false;
    };
  }, [d]);
  const all: Skill[] = catalog?.length
    ? catalog
    : d.skills.map((s) => ({
        ...s,
        project: s.name.startsWith("amk-") ? "AMK" : "SkyVektor",
        copies: [],
      }));
  const key = (s: Skill) => s.project + "/" + s.name;
  function toggle(skill: Skill) {
    const value = key(skill);
    const next = saved.includes(value)
      ? saved.filter((v) => v !== value)
      : [...saved, value];
    save(next);
    try {
      localStorage.setItem("studio.skills", JSON.stringify(next));
    } catch {
      /* Session only. */
    }
  }
  const list = all.filter(
    (s) =>
      (!project || s.project === project) &&
      (!favorites || saved.includes(key(s))) &&
      (s.name + " " + s.description)
        .toLowerCase()
        .includes(filter.toLowerCase().trim()),
  );
  return (
    <Card
      title="Catálogo"
      action={
        <span aria-live="polite" className="muted">
          {list.length === 1 ? "1 resultado" : list.length + " resultados"}
        </span>
      }
    >
      <div className="filters">
        <label>
          <Search size={20} />
          <input
            aria-label="Buscar por nombre o descripción"
            type="search"
            value={filter}
            placeholder="Buscar por nombre o descripción"
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <select
          aria-label="Proyecto"
          value={project}
          onChange={(e) => select(e.target.value)}
        >
          <option value="">Todos los proyectos</option>
          <option value="AMK">Agent Memory Kit</option>
          <option value="SkyVektor">SkyVektor</option>
          {!portable && (
            <>
              <option>ECC</option>
              <option>Studio</option>
            </>
          )}
        </select>
      </div>
      {!portable && (
        <button
          className="jump"
          aria-pressed={favorites}
          onClick={() => only(!favorites)}
        >
          {favorites ? "Ver todas" : "Solo favoritas"} · {saved.length}
        </button>
      )}
      {!list.length && (
        <Empty>No hay coincidencias. Cambia la búsqueda o el proyecto.</Empty>
      )}
      {list.map((s) => (
        <details key={key(s)} className="entry">
          <summary>
            <Blocks size={18} />
            {s.name} · {s.project}
          </summary>
          <p lang="en">{s.description}</p>
          {!portable && (
            <>
              <p>
                {s.copies.length
                  ? s.copies
                      .map(
                        (c) =>
                          c.client +
                          (c.matches ? " · coincide" : " · diferente"),
                      )
                      .join(", ")
                  : "Sin copia directa detectada"}
              </p>
              <button
                className="jump"
                aria-pressed={saved.includes(key(s))}
                onClick={() => toggle(s)}
              >
                {saved.includes(key(s))
                  ? "Quitar de favoritas"
                  : "Añadir a favoritas"}
              </button>
            </>
          )}
        </details>
      ))}
      <Evidence>
        Las copias directas se comparan con el SKILL.md original. Los plugins
        pueden proporcionar otras versiones. El catálogo no confirma la
        activación del cliente.
      </Evidence>
    </Card>
  );
}
function Sky({ d }: { d: Data }) {
  const [choice, choose] = useState("B");
  if (!d.runs.length)
    return (
      <Card title="Comparador">
        <Empty>No hay resultados de la matriz simulada de SkyVektor.</Empty>
      </Card>
    );
  const names: Record<string, string> = {
    A: "Sin evidencia",
    B: "Con evidencia",
    C: "Con verificación",
  };
  const stats = Object.keys(names).map((k) => {
    const a = d.runs.filter((r) => r.arm === k);
    return {
      k,
      n: a.length,
      ok: a.filter((r) => r.ok).length,
      ms: median(a.map((r) => r.ms)),
      checks: a.reduce((t, r) => t + r.checks, 0),
    };
  });
  const change = (v: number, unit: string) =>
    Math.abs(v) < 0.05
      ? "se mantiene"
      : (v > 0 ? "sube " : "baja ") + format(Math.abs(v)) + " " + unit;
  const a = stats[0],
    b = stats.find((s) => s.k === choice)!;
  return (
    <Card title="Comparador de estrategias">
      <div className="filters">
        <select
          aria-label="Estrategia frente a A"
          value={choice}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="B">A frente a B · Con evidencia</option>
          <option value="C">A frente a C · Con verificación</option>
        </select>
      </div>
      {a.n && a.n === b.n ? (
        <p className="callout">
          Con {b.k}, la tasa de acierto{" "}
          <b>
            {change(100 * (b.ok / b.n - a.ok / a.n), "puntos porcentuales")}
          </b>{" "}
          y la latencia mediana <b>{change(b.ms - a.ms, "ms")}</b> frente a A.
        </p>
      ) : (
        <Empty>No hay grupos de igual tamaño para comparar.</Empty>
      )}
      <div className="pairs">
        {[a, b].map((r) => (
          <article key={r.k}>
            <h3>
              {r.k} · {names[r.k]}
            </h3>
            <p>
              {r.ok} de {r.n} decisiones correctas
            </p>
            <p>
              {r.n ? format(r.ms) + " ms" : "Sin datos"} · {r.checks}{" "}
              comprobaciones
            </p>
          </article>
        ))}
      </div>
      <Evidence>
        SkyVektor · target/matrix-scripted.jsonl. Casos simulados con evidencia
        sintética. Los tiempos dependen del equipo. No se ejecutan acciones en
        el escritorio.
      </Evidence>
    </Card>
  );
}
function Learning() {
  const [patterns, set] = useState<Candidate[] | null | undefined>();
  const [busy, wait] = useState(false);
  return (
    <Card title="Patrones de trabajo">
      <p>
        AMK compara secuencias de pasos con tres fuentes independientes. Una
        variante puede añadir una inspección o una consulta de estado.
      </p>
      {portable ? (
        <Empty>
          Las propuestas privadas solo están disponibles en el equipo de origen.
        </Empty>
      ) : (
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            wait(true);
            try {
              set(await request("patterns"));
            } catch {
              set(null);
            } finally {
              wait(false);
            }
          }}
        >
          {busy ? "Consultando…" : "Consultar patrones"}
        </button>
      )}
      <div aria-live="polite">
        {patterns === null ? (
          <Empty>
            No se pudo consultar AMK. Comprueba la vinculación local.
          </Empty>
        ) : patterns?.length === 0 ? (
          <Empty>No hay propuestas vigentes.</Empty>
        ) : (
          patterns?.map((p, i) => (
            <article key={i}>
              <h3>{p.context}</h3>
              <p>{p.steps.join(" → ")}</p>
              <p>
                {p.support} fuentes ·{" "}
                {p.review_existing.join(", ") || "Sin skill asociada"}
              </p>
            </article>
          ))
        )}
      </div>
      <Evidence>
        Consulta local de amk patterns. No crea borradores ni concede permisos.
      </Evidence>
    </Card>
  );
}

const activityStates = {
  running: "En ejecución",
  done: "Terminada",
  failed: "Fallida",
  interrupted: "Interrumpida",
  silent: "Sin señal",
};
const kinds = {
  turn: "Turno automático",
  build: "Compilación",
  test: "Pruebas",
  review: "Revisión",
  sync: "Sincronización",
  "memory-sync": "Sincronización de memoria",
  deploy: "Despliegue",
  analysis: "Análisis",
};
type Live = {
  alerts: Incident[];
  signals: Partial<
    Record<ClientId, { updated: number; status: keyof typeof activityStates }>
  >;
  schema: "agent.live.v1";
  at: number;
  sources: {
    amk: { available: boolean; skills: number; audit: number | null };
    sky: {
      available: boolean;
      skills: number;
      runs: number;
      modified: number | null;
    };
    devops: {
      checks: null | { ok: number; error: number; skip: number };
      modified: number | null;
    };
    router?: {
      report: null | {
        ok: boolean;
        mode?: string;
        hybrid_ecc?: boolean;
        amk_memory_connected: boolean;
        checks: { ok: number; error: number; skip: number };
        providers: {
          id: string;
          auth_mode: string;
          healthy: boolean;
          model_count: number;
        }[];
        lanes: {
          fast: string | null;
          balanced: string | null;
          reasoning: string | null;
          vision: string | null;
        };
        tasks: Record<string, string | null>;
        stats: {
          requests: number;
          cache_pinned: number;
          escalations: number;
          failovers: number;
          estimated_tokens_saved: number;
        };
      };
      modified: number | null;
    };
  };
  tasks: {
    agent: string;
    kind: keyof typeof kinds;
    started: number;
    updated: number;
    status: keyof typeof activityStates;
  }[];
};

const clientNames = {
  codex: "Codex",
  copilot: "GitHub Copilot CLI",
  claude: "Claude Code",
  opencode: "OpenCode",
};
type ClientId = keyof typeof clientNames;
type ClientCheck = {
  detected: boolean;
  settings: "configured" | "absent" | "different" | "unknown";
  permission: "trusted" | "pending" | "disabled" | "unknown";
};
type Diagnosis = {
  schema: "agent.diagnostics.v1";
  clients: Record<ClientId, ClientCheck>;
  offline: boolean;
};
const settingLabels = {
  configured: "Configurado",
  absent: "Sin configurar",
  different: "Configuración distinta",
  unknown: "Configuración inaccesible",
};
const permissions = {
  trusted: "Autorizado",
  pending: "Pendiente de autorización",
  disabled: "Desactivado",
  unknown: "Autorización sin comprobar",
};

function ClientHelp({
  id,
  check,
  seen,
  offline,
}: {
  id: ClientId;
  check: ClientCheck;
  seen: boolean;
  offline: boolean;
}) {
  return (
    <details>
      <summary>Qué hacer con {clientNames[id]}</summary>
      {!check.detected && (
        <p>
          Comprueba que <code>{id}</code> está instalado y en el PATH del
          proceso de Studio. Reinicia Studio si has cambiado el PATH.
        </p>
      )}
      {check.settings === "absent" && (
        <p>
          Ejecuta <code>amk-dashboard hooks install {id}</code> y reinicia el
          cliente.
        </p>
      )}
      {check.settings === "different" && (
        <p>
          Compara los ajustes con <code>amk-dashboard hooks print {id}</code>.
          Integra solo lo que falte y conserva los demás hooks.
        </p>
      )}
      {check.settings === "unknown" && (
        <p>
          Comprueba los permisos y la ubicación del archivo con{" "}
          <code>amk-dashboard hooks status {id}</code>.
        </p>
      )}
      {id === "codex" &&
        check.settings === "configured" &&
        check.permission !== "trusted" && (
          <p>
            {offline
              ? "El modo sin conexión omite la consulta de permisos. "
              : ""}
            Abre <code>/hooks</code> en Codex, revisa los comandos de Studio y{" "}
            {check.permission === "disabled" ? "actívalos" : "autorízalos"} si
            confías en ellos. Vuelve a comprobar el diagnóstico.
          </p>
        )}
      {check.settings === "configured" && (
        <p>
          {seen
            ? "El panel recibe turnos automáticos. Si dejan de llegar, comprueba"
            : "Inicia un turno en el cliente y espera unos segundos. Si no aparece, comprueba"}{" "}
          que STUDIO_AUTO no sea 0 y que ambos procesos compartan STUDIO_STATE.
        </p>
      )}
    </details>
  );
}
function Diagnostics({
  signals,
  stale,
}: {
  signals: Live["signals"];
  stale: boolean;
}) {
  const [report, setReport] = useState<Diagnosis | null>(null);
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    let mounted = true;
    async function check() {
      try {
        const res = await fetch("/api/v1/agents", {
          headers: { "x-amk-dashboard": "1" },
          signal: controller.signal,
        });
        if (!res.ok) throw Error();
        const data: Diagnosis = await res.json();
        if (data.schema !== "agent.diagnostics.v1") throw Error();
        if (mounted) setReport(data);
      } catch {
        if (mounted) {
          setReport(null);
          setError(true);
        }
      } finally {
        clearTimeout(timeout);
        if (mounted) setBusy(false);
      }
    }
    check();
    return () => {
      mounted = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [revision]);
  return (
    <section className="diagnostics" aria-labelledby="diagnostic-heading">
      <div className="activity-controls">
        <h3 id="diagnostic-heading">Diagnóstico de agentes</h3>
        <button
          className="jump"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(false);
            setRevision((n) => n + 1);
          }}
        >
          <RefreshCw aria-hidden="true" size={16} />{" "}
          {busy ? "Comprobando…" : "Comprobar de nuevo"}
        </button>
      </div>
      <p role="status">
        {error
          ? "No se pudo consultar la configuración. Vuelve a intentarlo."
          : busy
            ? "Consultando los clientes locales…"
            : "Se muestran los turnos automáticos de las últimas 24 horas."}
      </p>
      {report && (
        <div className="sources client-list">
          {(Object.keys(clientNames) as ClientId[]).map((id) => {
            const check = report.clients[id];
            const signal = signals?.[id];
            const active = signal?.status === "running" && !stale;
            return (
              <div key={id}>
                <b>{clientNames[id]}</b>
                <p>
                  {check.detected ? "Detectado" : "No detectado en PATH"} ·{" "}
                  {settingLabels[check.settings]}
                </p>
                {id === "codex" && check.settings === "configured" && (
                  <strong
                    className={
                      check.permission === "trusted" ? "good" : "attention"
                    }
                  >
                    {permissions[check.permission]}
                  </strong>
                )}
                <small className={active ? "good" : ""}>
                  {stale
                    ? "Actividad sin actualizar"
                    : !signal
                      ? "Sin turnos en 24 h"
                      : active
                        ? "Activo ahora"
                        : signal.status === "silent"
                          ? "Sin señal desde " + date(signal.updated)
                          : "Último turno · " + date(signal.updated)}
                </small>
                <ClientHelp
                  id={id}
                  check={check}
                  seen={!!signal}
                  offline={report.offline}
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function useLive() {
  const [live, setLive] = useState<Live | null>(null);
  const [stale, setStale] = useState(false);

  useEffect(() => {
    if (portable) return;
    let stopped = false;
    let timer: number;
    async function poll() {
      try {
        const response = await fetch("/api/v1/live", {
          headers: { "x-amk-dashboard": "1" },
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) throw Error();
        const value: Live = await response.json();
        if (value.schema !== "agent.live.v1") throw Error();
        if (!stopped) {
          setLive(value);
          setStale(false);
        }
      } catch {
        if (!stopped) setStale(true);
      } finally {
        if (!stopped) timer = window.setTimeout(poll, 5000);
      }
    }
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
  return { live, stale };
}
const LiveContext = createContext<ReturnType<typeof useLive>>({
  live: null,
  stale: false,
});
function Activity({ compact = false }: { compact?: boolean }) {
  const { live, stale } = useContext(LiveContext);
  const [filter, setFilter] = useState("");
  const tasks = live?.tasks.filter((t) => !filter || t.status === filter) ?? [];
  const active = live?.tasks.filter((t) => t.status === "running").length ?? 0;
  const [routerMode, setRouterMode] = useState("balanced");
  const [routerBusy, setRouterBusy] = useState(false);
  const [routerMsg, setRouterMsg] = useState<string | null>(null);
  const sources = live?.sources;
  const checks = sources?.devops.checks;
  const routerReport = sources?.router?.report ?? null;
  const routerModels =
    routerReport?.providers.reduce((sum, p) => sum + p.model_count, 0) ?? 0;
  const routerHealthy =
    routerReport?.providers.filter((p) => p.healthy).length ?? 0;
  const routerTasks = routerReport ? Object.entries(routerReport.tasks) : [];
  const routerModes: Record<string, string> = {
    economy: "Ahorro",
    balanced: "Equilibrado",
    quality: "Calidad",
    military: "Grado militar",
  };
  async function reevaluateRouter() {
    setRouterBusy(true);
    setRouterMsg(null);
    try {
      const res = await fetch("/api/v1/router/reevaluate", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-amk-dashboard": "1",
        },
        body: JSON.stringify({ mode: routerMode, benchmark: false }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setRouterMsg(data.error || "No se pudo reevaluar con amr");
      } else {
        setRouterMsg("Evaluación híbrida ECC actualizada");
      }
    } catch {
      setRouterMsg("No se pudo conectar con el servidor local");
    } finally {
      setRouterBusy(false);
    }
  }
  return (
    <Card
      title="Actividad de agentes"
      wide="activity"
      action={compact ? <Jump i={4} label="Ver actividad" /> : null}
    >
      <p className="activity-note">
        {stale
          ? "Sin conexión · Últimos datos recibidos"
          : !live
            ? "Consultando actividad…"
            : "Actualizado a las " +
              new Date(live.at * 1000).toLocaleTimeString("es-ES")}
      </p>
      {live && (
        <>
          {compact ? (
            <p>
              {active === 0
                ? "Sin tareas registradas en ejecución"
                : active === 1
                  ? "1 tarea en ejecución"
                  : active + " tareas en ejecución"}{" "}
              · {live.tasks.length} en el historial visible
            </p>
          ) : (
            <>
              <Diagnostics signals={live.signals} stale={stale} />
              <div className="sources">
                <div>
                  <b>Agent Memory Kit</b>
                  <p>
                    {sources?.amk.available
                      ? sources.amk.skills + " skills"
                      : "Catálogo no disponible"}
                  </p>
                  <small>
                    {sources?.amk.audit
                      ? "Auditoría · " + date(sources.amk.audit)
                      : "Sin auditoría"}
                  </small>
                </div>
                <div>
                  <b>SkyVektor</b>
                  <p>
                    {sources?.sky.available
                      ? sources.sky.skills + " skills"
                      : "Catálogo no disponible"}
                  </p>
                  <small>
                    {sources?.sky.modified
                      ? sources.sky.runs +
                        " simulaciones · " +
                        date(sources.sky.modified)
                      : "Sin matriz"}
                  </small>
                </div>
                <div>
                  <b>Agent DevOps Kit</b>
                  <p>
                    {checks
                      ? checks.ok + " correctas · " + checks.error + " errores"
                      : "Sin diagnóstico válido"}
                  </p>
                  <small>
                    {checks && sources?.devops.modified
                      ? checks.skip +
                        " omitidas · " +
                        date(sources.devops.modified)
                      : "Importa el informe de doctor"}
                  </small>
                </div>
                <div>
                  <b>Agent Model Router</b>
                  <p>
                    {routerReport
                      ? routerHealthy +
                        " proveedores · " +
                        routerModels +
                        " modelos"
                      : "Sin evaluación publicada"}
                  </p>
                  <small>
                    {routerReport
                      ? routerReport.stats.estimated_tokens_saved +
                        " tokens ahorrados · " +
                        (routerModes[routerReport.mode ?? "balanced"] ??
                          "Equilibrado") +
                        " · " +
                        (routerReport.hybrid_ecc !== false
                          ? "Híbrido ECC"
                          : "Estándar") +
                        " · " +
                        (routerReport.amk_memory_connected
                          ? "AMK conectado"
                          : "AMK local")
                      : "Ejecuta amr evaluate --publish"}
                  </small>
                  <div className="row router-controls">
                    <select
                      aria-label="Prioridad calidad o coste del router"
                      value={routerMode}
                      onChange={(e) => setRouterMode(e.target.value)}
                      disabled={routerBusy}
                    >
                      <option value="economy">Ahorro</option>
                      <option value="balanced">Equilibrado</option>
                      <option value="quality">Calidad</option>
                      <option value="military">Grado militar</option>
                    </select>
                    <button
                      type="button"
                      className="btn"
                      onClick={reevaluateRouter}
                      disabled={routerBusy}
                    >
                      {routerBusy ? "Reevaluando…" : "Reevaluar modelos"}
                    </button>
                  </div>
                  {routerMsg && <small>{routerMsg}</small>}
                </div>
              </div>
              {routerReport && routerTasks.length > 0 && (
                <details className="detail">
                  <summary>
                    Evaluación de modelos por tarea ({routerTasks.length}{" "}
                    tareas)
                  </summary>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Tarea</th>
                          <th>Mejor modelo evaluado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {routerTasks.map(([taskSlug, chosen]) => (
                          <tr key={taskSlug}>
                            <td>{taskSlug}</td>
                            <td>{chosen ?? "Sin modelo disponible"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
              <div className="row activity-controls">
                <h3>Últimas 24 horas</h3>
                <select
                  aria-label="Filtrar tareas por estado"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                >
                  <option value="">Todos los estados</option>
                  {Object.entries(activityStates).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              {tasks.length === 0 ? (
                <Empty>
                  {filter
                    ? "Sin tareas con ese estado."
                    : "Sin actividad registrada. Conecta un cliente o usa amk-dashboard track."}
                </Empty>
              ) : (
                tasks.map((t, index) => (
                  <div className="entry task" key={index}>
                    <div>
                      <b>
                        {t.agent} · {kinds[t.kind]}
                      </b>
                      <p>
                        {date(t.started)} · {format(t.updated - t.started)} s
                      </p>
                    </div>
                    <strong
                      className={
                        t.status === "running" && !stale ? "running" : ""
                      }
                    >
                      {activityStates[t.status]}
                    </strong>
                  </div>
                ))
              )}
              <Evidence>
                Hasta 32 tareas. Los turnos automáticos muestran «Sin señal»
                tras dos minutos sin eventos. Las tareas de amk-dashboard track
                se marcan como interrumpidas tras 15 segundos sin señal. Las
                simulaciones y auditorías se leen de archivos locales.
              </Evidence>
            </>
          )}
        </>
      )}
    </Card>
  );
}

function Knowledge({ d }: { d: Data }) {
  const notes = d.notes ?? [];
  const [selected, focus] = useState(-1);
  const current = notes[selected] ? selected : -1;
  const peers = notes
    .map((n, i) => ({
      ...n,
      i,
      out: d.edges?.some(([a, b]) => a === current && b === i),
      back: d.edges?.some(([a, b]) => a === i && b === current),
    }))
    .filter((n) => current < 0 || n.out || n.back);
  if (!notes.length) return null;
  return (
    <Card wide="activity" title="Grafo de memoria">
      <div className="row activity-controls">
        <select
          aria-label="Centrar grafo"
          value={current}
          onChange={(e) => focus(Number(e.target.value))}
        >
          <option value="-1">Proyecto completo</option>
          {notes.map((n, i) => (
            <option value={i} key={i}>
              {n.name}
            </option>
          ))}
        </select>
        <span>
          {notes.length} notas ·{" "}
          {d.edges ? d.edges.length + " enlaces" : "Solo inventario"}
        </span>
      </div>
      <div className="knowledge">
        <button type="button" className="primary" onClick={() => focus(-1)}>
          {notes[current]?.name ?? "Proyecto AMK"}
        </button>
        {peers.length ? (
          <div className="branches">
            {peers.map((n) => (
              <button key={n.i} onClick={() => focus(n.i)}>
                <b>{n.name}</b>
                <small>
                  {current < 0
                    ? n.kind === "managed"
                      ? "AMK"
                      : "Markdown"
                    : n.out && n.back
                      ? "Enlace mutuo"
                      : n.out
                        ? "Destino"
                        : "Origen"}
                </small>
              </button>
            ))}
          </div>
        ) : (
          <Empty>
            {d.edges
              ? "Sin enlaces en el inventario."
              : "Define STUDIO_VAULT para leer enlaces internos."}
          </Empty>
        )}
      </div>
      <Evidence>
        Selecciona una nota para explorar enlaces entrantes y salientes. Pulsa
        el nodo central para volver al proyecto. Se consideran hasta 500 notas
        del inventario de AMK y 8 MB de Markdown.
      </Evidence>
    </Card>
  );
}

function Screens({ d, i }: { d: Data; i: number }) {
  const measured = Object.values(d.report?.clients || {}).filter(
    (c) => c.status === "measured",
  );
  const n = measured.reduce((t, c) => t + c.total, 0),
    ok = measured.reduce((t, c) => t + c.passed, 0);
  const chart = (
    <Card
      title="Latencia de recuperación"
      wide="large"
      action={i === 0 ? <Jump i={6} /> : null}
    >
      <Chart data={d.latency} />
      {i !== 0 && (
        <Evidence>
          eval/reports/paired-latency.json · Medianas de 15 consultas
          consecutivas sobre 10 000 notas. Las dos versiones procesaron los
          mismos casos. Es una prueba histórica.
        </Evidence>
      )}
    </Card>
  );
  const clients = (
    <Card
      title="Pruebas por cliente"
      wide="small"
      action={i === 0 ? <Jump i={4} label="Ver pruebas" /> : null}
    >
      <Agents d={d} />
      {i !== 0 && (
        <Evidence>
          Última auditoría local de AMK. Las pruebas sintéticas miden selección,
          activación y contenido esperado. Un cliente sin medición no cuenta
          como fallo.
        </Evidence>
      )}
    </Card>
  );
  const note = (
    <Card
      title="Notas del proyecto"
      wide="half"
      action={i === 0 ? <Jump i={1} label="Ver memoria" /> : null}
    >
      {d.notes?.length ? (
        d.notes.map((r, index) => (
          <div className="entry row" key={r.name}>
            <FileText size={18} />
            <span>
              {r.name}
              {d.conflicts?.indices.includes(index) && (
                <strong className="conflict-label"> · Posible conflicto</strong>
              )}
            </span>
            <small className="end">
              {r.kind === "managed" ? "AMK" : "Markdown"}
            </small>
          </div>
        ))
      ) : (
        <Empty>
          {portable
            ? "Las notas privadas se excluyen del informe."
            : d.notes
              ? "Inventario vacío."
              : "Inventario local no disponible."}
        </Empty>
      )}
      {i !== 0 && (
        <Evidence>
          amk inventory · Solo se muestran nombres de la memoria vinculada a
          Agent Memory Kit.
        </Evidence>
      )}
    </Card>
  );
  const audit = (
    <Card
      title="Revisión de skills"
      wide="half"
      action={i === 0 ? <Jump i={7} label="Ver revisión" /> : null}
    >
      {!d.report ? (
        <Empty>No se encontró el informe de auditoría local.</Empty>
      ) : portable ? (
        <p>Los hallazgos se consultan en el equipo de origen.</p>
      ) : d.report.findings.length ? (
        d.report.findings.map(([kind, name, detail], k) => (
          <article key={k}>
            <h3>{name}</h3>
            <p>
              {kind} · {detail}
            </p>
          </article>
        ))
      ) : (
        <div className="row good">
          <span className="tile">
            <CircleCheck />
          </span>
          <div>
            <b>Sin hallazgos</b>
            <p>La última revisión no propuso cambios.</p>
          </div>
        </div>
      )}
      {d.modified && (
        <p className="muted">Informe local · {date(d.modified)}</p>
      )}
      {i !== 0 && (
        <Evidence>
          target/skill-audit/report.json · Revisión de referencias locales,
          solapamiento textual y resultados medidos. Las propuestas requieren
          aprobación humana.
        </Evidence>
      )}
    </Card>
  );
  const metrics = (
    <>
      <Metric
        label="Skills de AMK y SkyVektor"
        value={format(d.skills.length)}
        detail={
          d.skills.filter((s) => s.name.startsWith("amk-")).length +
          " de AMK · " +
          d.skills.filter((s) => s.name.startsWith("skyvektor-")).length +
          " de SkyVektor"
        }
        icon={Blocks}
        i={2}
        tone="blue"
      />
      <Metric
        label="Pruebas superadas"
        value={n ? ok + " / " + n : "Sin datos"}
        detail={measured.length + " clientes evaluados"}
        icon={CircleCheck}
        i={4}
        tone="mint"
      />
      <Metric
        label="Simulaciones"
        value={format(d.runs.length)}
        detail={d.runs.length ? "Matriz de SkyVektor" : "Matriz no disponible"}
        icon={Orbit}
        i={5}
        tone="purple"
      />
    </>
  );
  if (i === 2) return <Skills d={d} />;
  if (i === 3) return <Learning />;
  if (i === 5) return <Sky d={d} />;
  if (i === 1)
    return (
      <div className="grid">
        {!portable && <Knowledge d={d} />}
        {note}
        <Card title="Piloto de memoria" wide="half">
          {d.counts ? (
            Object.entries(d.counts).map(([k, v]) => (
              <div key={k} className="entry row">
                {(
                  {
                    reused: "Reutilizaciones",
                    "no-match": "Sin coincidencia",
                    obsolete: "Respuestas obsoletas",
                    "repeated-correction": "Correcciones repetidas",
                  } as Record<string, string>
                )[k] || k}
                <b className="end">{v}</b>
              </div>
            ))
          ) : (
            <Empty>Sin medición local.</Empty>
          )}
          <Evidence>
            amk pilot status · Recuento de observaciones del período activo en
            el proyecto.
          </Evidence>
        </Card>
      </div>
    );
  if (i === 4)
    return (
      <>
        {!portable && <Activity />}
        {clients}
        <Card title="Cómo se evalúa">
          <p>
            Se prueban veinte solicitudes de clasificación y cuatro situaciones
            de uso. La activación debe coincidir con la skill esperada y la
            respuesta debe incluir el dato solicitado.
          </p>
          <Jump i={6} label="Ver evaluaciones" />
        </Card>
      </>
    );
  if (i === 6)
    return (
      <>
        {chart}
        <Card title="Resultados por cliente">
          <Agents d={d} />
          <Jump i={4} label="Consultar metodología" />
        </Card>
      </>
    );
  if (i === 7)
    return (
      <>
        {audit}
        <Card title="Privacidad y permisos">
          <p>
            El panel solo consulta datos. Las acciones de escritorio y la
            aprobación de cambios permanecen fuera del panel.
          </p>
          <p>
            El informe portátil incluye datos de pruebas, simulaciones y
            descripciones del catálogo. Excluye notas, actividad del piloto y
            propuestas privadas.
          </p>
        </Card>
      </>
    );
  return (
    <div className="grid">
      {metrics}
      {!portable && <Activity compact />}
      {chart}
      {clients}
      {note}
      {audit}
    </div>
  );
}

function App() {
  const activity = useLive();
  const route = () => Math.max(0, routes.indexOf(location.hash.slice(1)));
  const [i, select] = useState(route);
  const [d, data] = useState<Data | null>(null);
  const [busy, wait] = useState(false),
    [error, fail] = useState(false),
    [menu, toggle] = useState(false);
  const [dark, theme] = useState(
    () => matchMedia("(prefers-color-scheme:dark)").matches,
  );
  const modal = useRef<HTMLDialogElement>(null),
    heading = useRef<HTMLHeadingElement>(null),
    open = useRef<HTMLButtonElement>(null);
  const [q, query] = useState("");
  const refresh = async () => {
    wait(true);
    fail(false);
    try {
      data(portable ? JSON.parse(meta) : await request("overview"));
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  };
  function search() {
    query("");
    modal.current?.showModal();
  }
  useEffect(() => {
    refresh();
    const change = () => {
      select(route());
      toggle(false);
      modal.current?.close();
      window.scrollTo(0, 0);
      setTimeout(() => heading.current?.focus(), 0);
    };
    const resized = () => {
      if (matchMedia("(min-width:64.01rem)").matches) toggle(false);
    };
    addEventListener("resize", resized);
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!document.querySelector(".notices[open], .pair-dialog[open]"))
          search();
      }
      if (e.key === "Escape") {
        toggle(false);
      }
    };
    addEventListener("hashchange", change);
    addEventListener("keydown", key);
    return () => {
      removeEventListener("resize", resized);
      removeEventListener("hashchange", change);
      removeEventListener("keydown", key);
    };
  }, []);
  useEffect(() => {
    document.title = pages[i][0] + " · Agent Memory Studio";
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [i, dark]);
  const matches = pages
    .map(([name, Icon], index) => ({ name, Icon, index }))
    .filter((p) =>
      (p.name + " " + info[p.index]).toLowerCase().includes(q.toLowerCase()),
    );
  return (
    <>
      <a
        className="skip"
        href="#contenido"
        onClick={(e) => {
          e.preventDefault();
          heading.current?.focus();
        }}
      >
        Saltar al contenido
      </a>
      <div
        className={"shell " + (menu ? "opened" : "")}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            toggle(false);
            requestAnimationFrame(() => open.current?.focus());
          }
        }}
      >
        <aside id="side">
          <div className="brand">
            <span className="logo">
              <Layers size={24} />
            </span>
            <b>Agent Memory Studio</b>
            <button
              className="mobile end"
              aria-label="Cerrar menú"
              onClick={() => {
                toggle(false);
                requestAnimationFrame(() => open.current?.focus());
              }}
            >
              <X />
            </button>
          </div>
          <nav aria-label="Secciones">
            {pages.map(([name, Icon], j) => (
              <div key={name}>
                {[0, 4, 6].includes(j) && (
                  <p className="group">
                    {j === 0
                      ? "Espacio de trabajo"
                      : j === 4
                        ? "Integraciones"
                        : "Supervisión"}
                  </p>
                )}
                <a
                  href={link(j)}
                  aria-current={i === j ? "page" : undefined}
                  onClick={() => {
                    toggle(false);
                    requestAnimationFrame(() => heading.current?.focus());
                  }}
                >
                  <Icon />
                  {name}
                </a>
              </div>
            ))}
          </nav>
          <div className="sidefoot">
            <HardDrive />
            <div>
              <b>{portable ? "Informe portátil" : "Entorno local"}</b>
              <small>Solo lectura</small>
            </div>
          </div>
        </aside>
        {menu && (
          <button
            className="veil"
            aria-label="Ocultar menú"
            onClick={() => toggle(false)}
          />
        )}
        <div className="workspace" inert={menu}>
          <header>
            <button
              ref={open}
              className="mobile"
              aria-label="Abrir menú"
              aria-expanded={menu}
              aria-controls="side"
              onClick={() => {
                toggle(true);
                setTimeout(
                  () =>
                    document
                      .querySelector<HTMLElement>("#side button")
                      ?.focus(),
                  0,
                );
              }}
            >
              <Menu />
            </button>
            <div className="crumb">
              <span>Panel</span>
              <ChevronRight size={16} />
              <b>{pages[i][0]}</b>
            </div>
            <button
              className="search end"
              title="Buscar secciones"
              aria-keyshortcuts="Control+k Meta+k"
              onClick={search}
            >
              <Search size={18} />
              <span>Buscar secciones</span>
              <kbd>{navigator.platform.includes("Mac") ? "⌘" : "Ctrl"} K</kbd>
            </button>
            {!portable && (
              <Notifications
                incidents={activity.live?.alerts}
                stale={activity.stale}
                conflicts={error ? null : (d?.conflicts ?? null)}
                memoryAt={d?.at}
                total={d?.notes?.length ?? 0}
                date={date}
                kinds={kinds}
                clients={clientNames}
              />
            )}
            <button
              className="icon"
              aria-label={dark ? "Usar tema claro" : "Usar tema oscuro"}
              onClick={() => theme(!dark)}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
            {!portable && (
              <button
                className="icon"
                aria-label="Actualizar datos"
                disabled={busy}
                onClick={refresh}
              >
                <RefreshCw className={busy ? "spin" : ""} />
              </button>
            )}
          </header>
          <main id="contenido">
            <div className="heading">
              <div>
                <h1 ref={heading} tabIndex={-1}>
                  {pages[i][0]}
                </h1>
                <p>
                  {i === 0 && d
                    ? (portable ? "Informe del " : "Actualizado el ") +
                      date(d.at)
                    : info[i]}
                </p>
              </div>
              {!portable && (
                <div className="exports">
                  <PairMobile />
                  <a
                    className="jump"
                    href="/movil.json"
                    download="AMK-movil.json"
                  >
                    <Download size={18} />
                    Para móvil
                  </a>
                  <a
                    className="primary"
                    href="/informe.html"
                    download="AMK.html"
                  >
                    <Download size={18} />
                    Informe portátil
                  </a>
                </div>
              )}
            </div>
            <div role="status">
              {busy
                ? "Actualizando datos…"
                : error
                  ? "No se pudieron leer los datos. Vuelve a intentarlo."
                  : ""}
            </div>
            <LiveContext.Provider value={activity}>
              {d && <Screens key={i} d={d} i={i} />}
            </LiveContext.Provider>
          </main>
        </div>
      </div>
      <dialog aria-label="Buscar secciones" ref={modal}>
        <div className="row">
          <input
            type="search"
            autoFocus
            aria-label="Nombre de la sección"
            placeholder="Buscar secciones"
            value={q}
            onChange={(e) => query(e.target.value)}
          />
          <button
            aria-label="Cerrar búsqueda"
            onClick={() => modal.current?.close()}
          >
            <X />
          </button>
        </div>
        {matches.map(({ name, Icon, index }) => (
          <a
            className="row entry"
            key={name}
            href={link(index)}
            onClick={() => modal.current?.close()}
          >
            <Icon />
            {name}
          </a>
        ))}
        {!matches.length && <Empty>No hay resultados.</Empty>}
      </dialog>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
