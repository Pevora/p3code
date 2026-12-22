mod capture;
mod feedback;
mod ipc;
mod protocols;
use std::{error::Error, io::Write, path::Path};
type Result<T> = std::result::Result<T, Box<dyn Error>>;

fn emit(value: serde_json::Value) -> Result<()> {
    println!("{value}");
    std::io::stdout().flush()?;
    Ok(())
}

/// Metadata of the captured window, or none if it changed while the capture ran.
fn captured_metadata(captured: &ipc::Window, after: Vec<ipc::Window>) -> Option<serde_json::Value> {
    // Never pair text with a different/closed window or stale geometry.
    after
        .into_iter()
        .find(|w| w.address == captured.address)
        .filter(|w| captured.matches_after_capture(w))
        .map(|_| captured.metadata())
}

fn run() -> Result<()> {
    ipc::session_directory()?;
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("check") => emit(serde_json::json!({"feedbackAvailable": capture::check()?})),
        Some("capture") if args.len() == 3 => {
            ipc::ensure_unlocked()?;
            let window = ipc::active_window()?;
            capture::capture(window.address()?, Path::new(&args[2]))?;
            ipc::ensure_unlocked()?;
            emit(serde_json::json!({"window": captured_metadata(&window, ipc::windows()?)}))
        }
        Some("activate") if args.len() == 4 => {
            ipc::activate(args[2].parse()?, &args[3])?;
            Ok(())
        }
        Some("feedback") if args.len() == 4 => {
            feedback::run(Path::new(&args[2]), serde_json::from_str(&args[3])?)
        }
        _ => Err("Expected check, capture <directory>, activate <pid> <title>, or feedback <directory> <options>".into()),
    }
}

fn main() {
    if let Err(error) = run() {
        eprintln!("{error}");
        std::process::exit(1);
    }
}
