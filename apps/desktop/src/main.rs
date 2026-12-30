#![cfg_attr(windows, windows_subsystem = "windows")]
mod alerts;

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
    let ipc_origin = url.clone();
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

    let smoke = std::env::args().any(|arg| arg == "--smoke-test");
    if smoke {
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_secs(60));
            std::process::exit(2);
        });
        builder = builder
            .with_initialization_script(
                r#"setInterval(() => {
                    if (document.querySelector('.metric') && document.querySelectorAll('nav a').length === 8 && document.querySelector('.alert-settings') && typeof window.studioAlerts === 'string')
                        window.ipc.postMessage('ready');
                }, 200);"#,
            );
    }
    let initial = if smoke {
        "window.studioAlerts='';".to_owned()
    } else {
        alerts::init()
    };
    builder = builder
        .with_initialization_script(&initial)
        .with_ipc_handler(move |request| {
            if !request.uri().to_string().starts_with(&ipc_origin) {
                return;
            }
            if smoke {
                if request.body() == "ready" {
                    std::process::exit(0);
                }
            } else {
                alerts::handle(request.body());
            }
        });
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
