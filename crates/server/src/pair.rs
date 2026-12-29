use amk_dashboard::paired_report;
use axum::{
    http::{header, HeaderMap, StatusCode},
    routing::get,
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

pub async fn serve(args: &[String]) -> Result<(), Box<dyn std::error::Error>> {
    if args.len() != 2 {
        return Err("Usage: amk-dashboard pair PRIVATE_IPV4:PORT NEW_FILE.json".into());
    }
    let addr: SocketAddrV4 = args[0].parse()?;
    if !addr.ip().is_loopback() && !addr.ip().is_private() {
        return Err("Select a loopback or private IPv4 address".into());
    }
    let listener = TcpListener::bind(addr)?;
    listener.set_nonblocking(true)?;
    let bound = listener.local_addr()?;
    let now = time::OffsetDateTime::now_utc();
    let mut params = rcgen::CertificateParams::new(vec![addr.ip().to_string()])?;
    params.not_before = now - time::Duration::minutes(5);
    params.not_after = now + time::Duration::hours(1);
    let key = rcgen::KeyPair::generate()?;
    let cert = params.self_signed(&key)?;
    let tls = RustlsConfig::from_der(vec![cert.der().to_vec()], key.serialize_der()).await?;
    let mut secret = [0; 32];
    getrandom::fill(&mut secret).map_err(|_| "OS random source unavailable")?;
    let token = URL_SAFE_NO_PAD.encode(secret);
    let pair = serde_json::json!({"schema":"agent.pair.v1","host":bound.ip().to_string(),"port":bound.port(),
        "certificate":STANDARD.encode(cert.der()),"token":token,"expires":params.not_after.unix_timestamp()});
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
    let expected = format!("Bearer {token}");
    let app = Router::new().route(
        "/v1/mobile",
        get(move |headers: HeaderMap| {
            let auth = headers
                .get(header::AUTHORIZATION)
                .map(|h| h.as_bytes())
                .unwrap_or_default();
            let valid = bool::from(auth.ct_eq(expected.as_bytes()));
            async move {
                if !valid {
                    return Err(StatusCode::UNAUTHORIZED);
                }
                Ok((
                    [(header::CACHE_CONTROL, "no-store")],
                    axum::Json(paired_report().await),
                ))
            }
        }),
    );
    let server = axum_server::from_tcp_rustls(listener, tls)?.serve(app.into_make_service());
    println!("Studio HTTPS {bound} · 60 min · Ctrl+C to revoke. Transfer the private pairing file and delete both copies.");
    tokio::select! {
        result=server=>result?,
        _=tokio::time::sleep(Duration::from_secs(3600))=>{},
        _=tokio::signal::ctrl_c()=>{},
    }
    Ok(())
}
