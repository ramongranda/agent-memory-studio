#![cfg_attr(windows, windows_subsystem = "windows")]

use tao::{
    dpi::LogicalSize,
    event::{Event, WindowEvent},
    event_loop::{ControlFlow, EventLoop},
    window::WindowBuilder,
};
use wry::{NewWindowResponse, WebViewBuilder};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let runtime = tokio::runtime::Runtime::new()?;
    let (url, _server) = runtime.block_on(amk_dashboard::start(0))?;
    let events = EventLoop::new();
    let window = WindowBuilder::new()
        .with_title("Agent Memory Studio")
        .with_inner_size(LogicalSize::new(1180, 800))
        .with_min_inner_size(LogicalSize::new(380, 480))
        .build(&events)?;

    let origin = url.clone();
    let mut builder = WebViewBuilder::new()
        .with_incognito(true)
        .with_url(&url)
        .with_navigation_handler(move |target| target.starts_with(&origin))
        .with_new_window_req_handler(|_, _| NewWindowResponse::Deny)
        .with_download_started_handler(move |target, _| {
            matches!(
                target.strip_prefix(&url),
                Some("movil.json" | "informe.html")
            )
        });

    if std::env::args().any(|arg| arg == "--smoke-test") {
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_secs(60));
            std::process::exit(2);
        });
        builder = builder
            .with_initialization_script(
                r#"setInterval(() => {
                    if (document.querySelector('.metric') && document.querySelectorAll('nav a').length === 8)
                        window.ipc.postMessage('ready');
                }, 200);"#,
            )
            .with_ipc_handler(|request| {
                if request.body() == "ready" {
                    std::process::exit(0);
                }
            });
    }
    #[cfg(any(windows, target_os = "macos"))]
    let webview = builder.build(&window)?;
    #[cfg(target_os = "linux")]
    let webview = {
        use tao::platform::unix::WindowExtUnix;
        use wry::WebViewBuilderExtUnix;
        builder.build_gtk(window.default_vbox().ok_or("Missing GTK container")?)?
    };

    events.run(move |event, _, control| {
        let _keep_alive = (&runtime, &window, &webview);
        *control = ControlFlow::Wait;
        if let Event::WindowEvent {
            event: WindowEvent::CloseRequested,
            ..
        } = event
        {
            *control = ControlFlow::Exit;
        }
    })
}
