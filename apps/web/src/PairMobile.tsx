import { useState, useRef, useEffect } from "react";
import { QrCode, X } from "lucide-react";

type Session =
  | { state: "idle"; hosts: string[] }
  | { state: "waiting"; matrix: string[]; remaining: number; host: string }
  | { state: "connected"; remaining: number; host: string };

function Code({ matrix }: { matrix: string[] }) {
  const size = matrix.length + 8;
  const path = matrix
    .map((row, y) =>
      Array.from(row, (cell, x) =>
        cell === "1" ? `M${x + 4} ${y + 4}h1v1h-1z` : "",
      ).join(""),
    )
    .join("");
  return (
    <svg
      className="pair-code"
      role="img"
      aria-label="Invitación QR de un solo uso"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="white" />
      <path d={path} fill="black" />
    </svg>
  );
}

export function PairMobile() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [session, setSession] = useState<Session>();
  const [host, setHost] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const seq = useRef(0);
  async function update(method = "GET") {
    const id = ++seq.current;
    if (method !== "GET") setBusy(true);
    try {
      const res = await fetch("/api/v1/pair", {
        method,
        headers: { "x-amk-dashboard": "1", "Content-Type": "application/json" },
        body: method === "POST" ? JSON.stringify(host) : undefined,
        signal: AbortSignal.timeout(6000),
      });
      if (id !== seq.current) return;
      if (res.status === 409 || res.status === 204) {
        setBusy(false);
        return void update();
      }
      if (!res.ok) throw Error();
      const data: Session = await res.json();
      if (id !== seq.current) return;
      if (data.state === "idle")
        setHost((old) =>
          data.hosts.includes(old)
            ? old
            : (data.hosts.find((ip) => ip.startsWith("192.168.")) ??
              data.hosts[0]),
        );
      setSession(data);
      setError("");
    } catch {
      if (id === seq.current) {
        setError(
          "No se pudo confirmar el estado. Comprueba la red y vuelve a consultar antes de crear otra conexión.",
        );
        setSession(undefined);
      }
    } finally {
      if (id === seq.current) setBusy(false);
    }
  }
  useEffect(() => {
    if (!session || session.state === "idle" || busy) return;
    const timer = setTimeout(
      () => update(),
      session.state === "waiting" ? 1000 : 5000,
    );
    return () => clearTimeout(timer);
  }, [session, busy]);
  return (
    <>
      <button
        className="jump pair-button"
        onClick={() => {
          dialog.current?.showModal();
          update();
        }}
      >
        <QrCode size={18} aria-hidden="true" />
        Vincular móvil
      </button>
      <dialog
        ref={dialog}
        className="pair-dialog"
        aria-labelledby="pair-title"
        onClose={() => {
          seq.current++;
          setSession(undefined);
          setError("");
          setBusy(false);
        }}
      >
        <div className="row">
          <h2 id="pair-title">Vincular móvil</h2>
          <button
            className="icon end"
            aria-label="Cerrar vinculación"
            onClick={() => dialog.current?.close()}
          >
            <X />
          </button>
        </div>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <button className="jump" onClick={() => update()}>
              Consultar estado
            </button>
          </>
        ) : !session ? (
          <p>Consultando…</p>
        ) : session.state === "idle" ? (
          <>
            <p>
              Conecta ambos dispositivos a la misma red privada. Elige la
              dirección de este equipo que puede alcanzar el móvil.
            </p>
            <label>
              Dirección local
              <select value={host} onChange={(e) => setHost(e.target.value)}>
                {session.hosts.map((ip) => (
                  <option key={ip} value={ip}>
                    {ip}
                    {ip === "127.0.0.1" ? " · Solo pruebas locales" : ""}
                  </option>
                ))}
              </select>
            </label>
            <p>
              El móvil podrá leer la actividad durante una hora. Puedes revocar
              el acceso aquí.
            </p>
            <button
              className="primary"
              disabled={!host || busy}
              onClick={() => update("POST")}
            >
              Generar QR
            </button>
          </>
        ) : (
          <>
            {session.state === "waiting" ? (
              <>
                <p>
                  En la app, pulsa <b>Conectar → Escanear QR</b>. Muestra este
                  código solo al dispositivo que quieras vincular.
                </p>
                <Code matrix={session.matrix} />
                <p>
                  Caduca en {session.remaining} s · {session.host}
                </p>
              </>
            ) : (
              <>
                <p role="status">
                  <b>Invitación canjeada</b> · {session.host}
                </p>
                <p>
                  Quedan hasta {Math.ceil(session.remaining / 60)} min. Si no
                  reconoces la conexión, revoca el acceso.
                </p>
              </>
            )}
            <p>
              Cerrar esta ventana mantiene la sesión. Puedes volver a «Vincular
              móvil» para detenerla.
            </p>
            <button
              className="primary"
              disabled={busy}
              onClick={() => update("DELETE")}
            >
              {session.state === "waiting"
                ? "Cancelar invitación"
                : "Revocar acceso"}
            </button>
          </>
        )}
      </dialog>
    </>
  );
}
