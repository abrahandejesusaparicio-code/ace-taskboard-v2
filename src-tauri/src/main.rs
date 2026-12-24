// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
  #[cfg(target_os = "linux")]
  if std::env::args().nth(1).as_deref() == Some("--folders") {
    return app_lib::serve_folders();
  }
  app_lib::run();
}
