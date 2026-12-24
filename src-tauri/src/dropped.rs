//! Files dragged onto the window. The web view of the desktop app doesn't hand them to the page
//! and, left alone, opens them in the app's place. So the page hears their names and sizes
//! (lib/dropped.ts) and asks for one by its number: it never says a path.

use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use tauri::{DragDropEvent, Emitter, Manager, Window, WindowEvent};

/// Everything dropped since the app opened. It only grows: others can arrive while one is being copied.
#[derive(Default)]
pub struct Dropped(Mutex<Vec<PathBuf>>);

/// What a page knows of a File.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct About {
    dropped: usize,
    name: String,
    size: u64,
    last_modified: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "lowercase")]
enum Drag {
    Over(bool),
    Files(Vec<About>),
}

impl Dropped {
    fn add(&self, paths: &[PathBuf]) -> Vec<About> {
        let mut all = self.0.lock().unwrap_or_else(|e| e.into_inner());
        let one = |path: &PathBuf| {
            // A link dragged from the browser comes as a path too, and there is nothing there.
            let about = fs::metadata(path).ok()?;
            let last_modified = about.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64;
            let name = path.file_name()?.to_string_lossy().into_owned();
            all.push(path.clone());
            // A folder is said to be empty: it can't be handed in.
            Some(About { dropped: all.len() - 1, name, size: if about.is_file() { about.len() } else { 0 }, last_modified })
        };
        paths.iter().filter_map(one).collect()
    }

    pub fn get(&self, which: usize) -> Result<PathBuf, String> {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).get(which).cloned().ok_or_else(|| "Ese archivo ya no está en la carpeta.".into())
    }
}

/// Tells the page that something is over the window, and what was dropped on it.
pub fn watch(window: &Window, event: &WindowEvent) {
    let WindowEvent::DragDrop(event) = event else { return };
    let drag = match event {
        DragDropEvent::Enter { .. } => Drag::Over(true),
        DragDropEvent::Drop { paths, .. } => Drag::Files(window.state::<Dropped>().add(paths)),
        DragDropEvent::Leave => Drag::Over(false),
        _ => return,
    };
    let _ = window.emit("drag", drag);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_file_has_its_number() {
        let dir = std::env::temp_dir().join(format!("ace-dropped-{}", std::process::id()));
        fs::create_dir_all(dir.join("Fotos")).unwrap();
        fs::write(dir.join("Taller 1 & solución.pdf"), "hola").unwrap();
        let all = Dropped::default();
        let got = all.add(&[dir.join("Taller 1 & solución.pdf"), PathBuf::from("https://example.com/a.pdf"), dir.join("no está.pdf"), dir.join("Fotos")]);
        assert_eq!(got.iter().map(|f| (f.dropped, f.name.as_str(), f.size)).collect::<Vec<_>>(), [(0, "Taller 1 & solución.pdf", 4), (1, "Fotos", 0)]);
        assert!(got[0].last_modified > 1_700_000_000_000);
        // The first ones keep their number when more arrive.
        assert_eq!(all.add(&[dir.join("Taller 1 & solución.pdf")])[0].dropped, 2);
        assert_eq!(all.get(1).unwrap(), dir.join("Fotos"));
        assert!(all.get(3).is_err());
        assert_eq!(serde_json::to_value(Drag::Over(true)).unwrap(), serde_json::json!({ "over": true }));
        assert_eq!(serde_json::to_value(Drag::Files(vec![])).unwrap(), serde_json::json!({ "files": [] }));
        fs::remove_dir_all(dir).unwrap();
    }
}
