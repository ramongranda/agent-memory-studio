use crate::paired_report;
use axum::{
    http::{header, HeaderMap, StatusCode},
    routing::{get, post},
    Router,
};
use axum_server::tls_rustls::RustlsConfig;
use base64::{
    engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD},
    Engine,
};
use std::{
    io::Write,
    net::{SocketAddrV4, TcpListener},
    time::Duration,
};
use subtle::ConstantTimeEq;

pub async fn serve(
    args: &[String],
    review: bool,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    if review
        && (args.len() != 3
            || args[2].trim().is_empty()
            || args[2].len() > 240
            || args[2].chars().any(|c| {
                c.is_control() || matches!(c,'\u{202a}'..='\u{202e}'|'\u{2066}'..='\u{2069}')
            }))
    {
        return Err(
            "Usage: amk-dashboard review PRIVATE_IPV4:PORT NEW_FILE.json 'short request'".into(),
        );
    }
    let duration = if review { 300 } else { 3600 };
    if !review && args.len() != 2 {
        return Err("Usage: amk-dashboard pair PRIVATE_IPV4:PORT NEW_FILE.json".into());
    }
    let addr: SocketAddrV4 = args[0].parse()?;
    if !addr.ip().is_loopback() && !addr.ip().is_private() {
        return Err("Select a loopback or private IPv4 address".into());
    }

    let Prepared {
        listener,
        tls,
        app,
        pair,
        push,
        deadline,
        mut inbox,
    } = prepare(addr, args.get(2).cloned()).await?;
    let bound = listener.local_addr()?;
    let mut options = std::fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options
        .open(&args[1])?
        .write_all(pair.to_string().as_bytes())?;
    let server = axum_server::from_tcp_rustls(listener, tls)?.serve(app.into_make_service());
    tokio::pin!(server);
    println!("Studio HTTPS {bound} · {duration} s · Ctrl+C to revoke. Transfer the private pairing file and delete both copies.");
    tokio::select! {
        _=push.monitor()=>return Err("Push monitor unavailable".into()),
        result=&mut server=>{result?;if review{return Err("Review stopped".into())}},
        _=tokio::time::sleep_until(deadline)=>{if review{return Err("Review expired".into())}},
        _=tokio::signal::ctrl_c()=>{if review{return Err("Review cancelled".into())}},
        decision=inbox.recv(), if review=>{
            // Keep the connection alive briefly to flush the response. Reject duplicate submissions.
            let _=tokio::time::timeout(Duration::from_secs(1),&mut server).await;
            if decision!=Some(true){return Err("Review rejected".into())}
            println!("Approved");
        }
    }
    Ok(())
}
pub(crate) fn authorized(headers: &HeaderMap, expected: &str) -> bool {
    let auth = headers
        .get(header::AUTHORIZATION)
        .map(|h| h.as_bytes())
        .unwrap_or_default();
    bool::from(auth.ct_eq(expected.as_bytes()))
}

fn review_report() -> serde_json::Value {
    use serde_json::json;
    let pages = [
        "overview",
        "memory",
        "skills",
        "learning",
        "agents",
        "sky",
        "eval",
        "governance",
    ]
    .into_iter()
    .map(|id| json!({"id":id,"title":"Revisión","source":"Sesión de decisión de Studio","rows":[]}))
    .collect::<Vec<_>>();
    json!({"schema":"amk.mobile.v1","at":time::OffsetDateTime::now_utc().unix_timestamp(),"sections":pages})
}

pub(crate) struct Prepared {
    pub listener: TcpListener,
    pub tls: RustlsConfig,
    pub app: Router,
    pub pair: serde_json::Value,
    pub push: crate::push::Push,
    pub deadline: tokio::time::Instant,
    inbox: tokio::sync::mpsc::Receiver<bool>,
}
pub(crate) async fn prepare(
    addr: SocketAddrV4,
    subject: Option<String>,
) -> Result<Prepared, Box<dyn std::error::Error + Send + Sync>> {
    let review = subject.is_some();
    let duration = if review { 300 } else { 3600 };
    let listener = TcpListener::bind(addr)?;
    listener.set_nonblocking(true)?;
    let bound = listener.local_addr()?;
    let now = time::OffsetDateTime::now_utc();
    let mut params = rcgen::CertificateParams::new(vec![addr.ip().to_string()])?;
    params.not_before = now - time::Duration::minutes(5);
    params.not_after = now + time::Duration::seconds(duration);
    let key = rcgen::KeyPair::generate()?;
    let cert = params.self_signed(&key)?;
    let tls = RustlsConfig::from_der(vec![cert.der().to_vec()], key.serialize_der()).await?;
    let mut secret = [0; 32];
    getrandom::fill(&mut secret).map_err(|_| "OS random source unavailable")?;
    let token = URL_SAFE_NO_PAD.encode(secret);
    let push = if review {
        crate::push::Push::default()
    } else {
        crate::push::Push::new()
    };
    let pair = serde_json::json!({"schema":"agent.pair.v1","push":push.channels(),"review":review,"host":bound.ip().to_string(),"port":bound.port(),
        "certificate":STANDARD.encode(cert.der()),"token":token,"expires":params.not_after.unix_timestamp()});
    let expected = format!("Bearer {token}");
    let (answer, inbox) = tokio::sync::mpsc::channel::<bool>(1);
    let answered = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));

    let mut nonce = [0u8; 16];
    getrandom::fill(&mut nonce).map_err(|_| "OS random source unavailable")?;
    let id = URL_SAFE_NO_PAD.encode(nonce);
    let challenge = subject.map(|text| serde_json::json!({"subject":text,"id":id}));
    let auth = expected.clone();
    let decision = answered.clone();
    let deadline = tokio::time::Instant::now() + Duration::from_secs(duration as u64);
    let push_auth = auth.clone();
    let registrations = push.clone();
    let app =
        Router::new()
            .route(
                "/v1/mobile",
                get(move |headers: HeaderMap| {
                    let valid = authorized(&headers, &expected);
                    let pending = challenge.clone();
                    let flag = answered.clone();
                    async move {
                        if !valid {
                            return Err(StatusCode::UNAUTHORIZED);
                        }
                        let mut report = if review {
                            review_report()
                        } else {
                            paired_report().await
                        };
                        if let Some(request) = pending {
                            if !flag.load(std::sync::atomic::Ordering::Acquire) {
                                report["review"] = request
                            }
                        }
                        Ok(([(header::CACHE_CONTROL, "no-store")], axum::Json(report)))
                    }
                }),
            )
            .route(
                "/v1/decision/{id}/{choice}",
                post(
                    move |headers: HeaderMap,
                          axum::extract::Path((key, choice)): axum::extract::Path<(
                        String,
                        String,
                    )>| {
                        let valid = review && authorized(&headers, &auth) && key == id;
                        let tx = answer.clone();
                        let done = decision.clone();
                        async move {
                            if !valid {
                                return StatusCode::FORBIDDEN;
                            }
                            let accepted = match choice.as_str() {
                                "approve" => true,
                                "reject" => false,
                                _ => return StatusCode::BAD_REQUEST,
                            };
                            if tokio::time::Instant::now() >= deadline
                                || done.swap(true, std::sync::atomic::Ordering::AcqRel)
                            {
                                return StatusCode::CONFLICT;
                            }
                            if tx.try_send(accepted).is_err() {
                                return StatusCode::GONE;
                            }
                            StatusCode::NO_CONTENT
                        }
                    },
                ),
            );
    let app = if review {
        app
    } else {
        app.route(
            "/v1/push",
            post(
                move |headers: HeaderMap, body: axum::body::Bytes| async move {
                    if !authorized(&headers, &push_auth) {
                        return StatusCode::UNAUTHORIZED;
                    }
                    if tokio::time::Instant::now() >= deadline {
                        return StatusCode::GONE;
                    }
                    registrations.update(&body)
                },
            )
            .layer(axum::extract::DefaultBodyLimit::max(8192)),
        )
    };
    Ok(Prepared {
        listener,
        tls,
        app,
        pair,
        push,
        deadline,
        inbox,
    })
}
