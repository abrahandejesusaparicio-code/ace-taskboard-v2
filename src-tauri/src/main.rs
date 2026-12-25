// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
  #[cfg(target_os = "linux")]
  match std::env::args().nth(1).as_deref() {
    Some("--folders") => return app_lib::serve_folders(),
    // The version that is about to be replaced asks it, to know that this one opens (update.rs).
    Some("--version") => return println!("{}", env!("CARGO_PKG_VERSION")),
    _ => {}
  }
  app_lib::run();
}
