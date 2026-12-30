use crate::pair::{prepare, Prepared};
use axum::{
    extract::State,
    http::{header, HeaderMap, StatusCode},
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use qrcode::{Color, QrCode};
use serde_json::{json, Value};
use std::{
    net::{Ipv4Addr, SocketAddr, SocketAddrV4},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
    time::Duration,
};
use tokio::{sync::Mutex, time::Instant};

type Slot = Arc<Mutex<Option<Session>>>;
struct Session {
    handle: axum_server::Handle<SocketAddr>,
    worker: tokio::task::JoinHandle<()>,
    claimed: Arc<AtomicBool>,
    matrix: Vec<String>,
    host: Ipv4Addr,
    cutoff: Instant,
    deadline: Instant,
}
impl Drop for Session {
    fn drop(&mut self) {
        self.handle.shutdown();
        self.worker.abort();
    }
}

fn addresses() -> Vec<Ipv4Addr> {
    let mut hosts: Vec<_> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|interface| match interface.ip() {
            std::net::IpAddr::V4(ip) if ip.is_private() => Some(ip),
            _ => None,
        })
        .collect();
    hosts.sort();
    hosts.dedup();
    hosts.push(Ipv4Addr::LOCALHOST);
    hosts
}

fn status(slot: &mut Option<Session>) -> Value {
    if slot.as_ref().is_some_and(|s| {
        s.worker.is_finished()
            || Instant::now() >= s.deadline
            || (!s.claimed.load(Ordering::Acquire) && Instant::now() >= s.cutoff)
    }) {
        *slot = None;
    }
    let Some(s) = slot else {
        return json!({"state":"idle","hosts":addresses()});
    };
    let claimed = s.claimed.load(Ordering::Acquire);
    let remaining = if claimed { s.deadline } else { s.cutoff }
        .saturating_duration_since(Instant::now())
        .as_secs();
    if claimed {
        s.matrix.clear();
        json!({"state":"connected","host":s.host,"remaining":remaining})
    } else {
        json!({"state":"waiting","host":s.host,"remaining":remaining,"matrix":s.matrix})
    }
}

async fn start(
    State(slot): State<Slot>,
    Json(host): Json<Ipv4Addr>,
) -> Result<Json<Value>, StatusCode> {
    if !addresses().contains(&host) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mut state = slot.lock().await;
    status(&mut state);
    if state.is_some() {
        return Err(StatusCode::CONFLICT);
    }
    let Prepared {
        listener,
        tls,
        app,
        pair,
        push,
        deadline,
        ..
    } = prepare(SocketAddrV4::new(host, 0), None)
        .await
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?;
    let mut random = [0; 32];
    getrandom::fill(&mut random).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let ticket = URL_SAFE_NO_PAD.encode(random);
    let cutoff = Instant::now() + Duration::from_secs(120);
    let invitation = json!({"schema":"agent.qr.v1","host":host,"port":pair["port"],"certificate":pair["certificate"],
        "token":ticket,"expires":crate::live::now()+120});
    let code =
        QrCode::new(invitation.to_string()).map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let matrix = code
        .to_colors()
        .chunks(code.width())
        .map(|row| {
            row.iter()
                .map(|pixel| if *pixel == Color::Dark { '1' } else { '0' })
                .collect()
        })
        .collect();
    let claimed = Arc::new(AtomicBool::new(false));
    let used = claimed.clone();
    let auth = format!("Bearer {ticket}");
    let app = app.route(
        "/v1/claim",
        post(move |headers: HeaderMap| {
            let valid = crate::pair::authorized(&headers, &auth);
            async move {
                if !valid {
                    return Err(StatusCode::UNAUTHORIZED);
                }
                if Instant::now() >= cutoff || used.swap(true, Ordering::AcqRel) {
                    return Err(StatusCode::GONE);
                }
                Ok(([(header::CACHE_CONTROL, "no-store")], Json(pair)))
            }
        }),
    );
    let handle = axum_server::Handle::default();
    let server = axum_server::from_tcp_rustls(listener, tls)
        .map_err(|_| StatusCode::SERVICE_UNAVAILABLE)?
        .handle(handle.clone())
        .serve(app.into_make_service());
    let redeemed = claimed.clone();
    let shutdown = handle.clone();
    let worker = tokio::spawn(async move {
        tokio::select! {
            _=server=>(),
            _=push.monitor()=>(),
            _=async {
                tokio::time::sleep_until(cutoff).await;
                if redeemed.load(Ordering::Acquire){tokio::time::sleep_until(deadline).await;}
            }=>(),
        }
        shutdown.shutdown();
    });
    *state = Some(Session {
        handle,
        worker,
        claimed,
        matrix,
        host,
        cutoff,
        deadline,
    });
    Ok(Json(status(&mut state)))
}

pub fn routes() -> Router {
    Router::new()
        .route(
            "/api/v1/pair",
            get(|State(slot): State<Slot>| async move { Json(status(&mut *slot.lock().await)) })
                .post(start)
                .delete(|State(slot): State<Slot>| async move {
                    *slot.lock().await = None;
                    StatusCode::NO_CONTENT
                }),
        )
        .with_state(Slot::default())
}
