// The session of the board's account (lib/account/session.ts): a file that only this app's user can
// read. It changes every hour, so it's replaced in one step: closing the app halfway can't leave it cut.

use std::fs;
use std::io::{ErrorKind, Write};
use std::path::Path;

/// Far more than a session takes.
const MOST: usize = 64 * 1024;

pub fn read(file: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(file) {
        Ok(text) => Ok(Some(text).filter(|t| !t.is_empty())),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

/// None forgets it.
pub fn write(file: &Path, text: Option<&str>) -> Result<(), String> {
    let done = match text {
        None => fs::remove_file(file).or_else(|e| if e.kind() == ErrorKind::NotFound { Ok(()) } else { Err(e) }),
        Some(text) if text.len() > MOST => return Err("Esa sesión no es válida.".into()),
        Some(text) => replace(file, text),
    };
    done.map_err(|e| e.to_string())
}

fn replace(file: &Path, text: &str) -> std::io::Result<()> {
    if let Some(dir) = file.parent() {
        fs::create_dir_all(dir)?;
    }
    let fresh = file.with_extension("new");
    // One left by a closing halfway may be there with anyone's permissions.
    let _ = fs::remove_file(&fresh);
    let mut how = fs::OpenOptions::new();
    how.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut how, 0o600);
    let mut f = how.open(&fresh)?;
    f.write_all(text.as_bytes())?;
    f.sync_all()?;
    fs::rename(&fresh, file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_kept_replaced_and_forgotten() {
        let dir = std::env::temp_dir().join(format!("ace-session-{}", std::process::id()));
        let file = dir.join("app/session");
        assert_eq!(read(&file), Ok(None));
        write(&file, None).unwrap();
        write(&file, Some("one")).unwrap();
        fs::write(file.with_extension("new"), "cut").unwrap();
        write(&file, Some("two")).unwrap();
        assert_eq!(read(&file).unwrap().as_deref(), Some("two"));
        assert!(!file.with_extension("new").exists());
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&fs::metadata(&file).unwrap().permissions()) & 0o777, 0o600);
        assert!(write(&file, Some(&"x".repeat(MOST + 1))).is_err());
        assert_eq!(read(&file).unwrap().as_deref(), Some("two"));
        write(&file, None).unwrap();
        assert_eq!(read(&file), Ok(None));
        fs::remove_dir_all(dir).unwrap();
    }
}
