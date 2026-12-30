mod pair;
mod push;
fn main() -> std::io::Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args.first().is_some_and(|s| s == "hooks") {
        return amk_dashboard::hooks::manage(&args[1..]);
    }
    if args.first().is_some_and(|s| s == "event") {
        let _ = amk_dashboard::events::receive(&args[1..], std::io::stdin().lock());
        println!("{{}}");
        return Ok(());
    }
    tokio::runtime::Runtime::new()?.block_on(run(args))
}
async fn run(args: Vec<String>) -> std::io::Result<()> {
    if args.first().is_some_and(|s| s == "pair" || s == "review") {
        return pair::serve(&args[1..], args[0] == "review")
            .await
            .map_err(|e| std::io::Error::other(e.to_string()));
    }
    if args.first().is_some_and(|s| s == "track") {
        std::process::exit(amk_dashboard::live::track(&args[1..])?);
    }
    let port = std::env::var("AMK_DASHBOARD_PORT")
        .ok()
        .map(|s| s.parse::<u16>().expect("Invalid port"))
        .unwrap_or(0);
    let (url, server) = amk_dashboard::start(port).await?;
    println!("{url}");
    server.await?
}
