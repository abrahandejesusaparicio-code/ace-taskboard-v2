use std::path::Path;

/// Reading the published timetable (lib/official) is a piece this repository doesn't have. With it in its
/// place, the app is built with it. Without it, the app is whole all the same.
const PORTAL: &str = "../private/portal/native/portal.rs";

fn main() {
  println!("cargo::rustc-check-cfg=cfg(portal)");
  println!("cargo::rerun-if-changed={PORTAL}");
  if Path::new(PORTAL).exists() {
    println!("cargo::rustc-cfg=portal");
  }
  tauri_build::build()
}
