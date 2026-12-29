#[tokio::main]
async fn main() -> std::io::Result<()> {
    let port = std::env::var("AMK_DASHBOARD_PORT")
        .ok()
        .map(|s| s.parse::<u16>().expect("Invalid port"))
        .unwrap_or(0);
    let (url, server) = amk_dashboard::start(port).await?;
    println!("{url}");
    server.await?
}
