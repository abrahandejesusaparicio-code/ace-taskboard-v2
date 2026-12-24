//! Files that live in Moodle: what a teacher attached and what the student handed in. They
//! are fetched only when someone opens them, looked at before they are used, and kept for a
//! while in the app's cache. The interface asks through the commands in lib.rs.

use crate::net::{self, MOODLE, Paths, SERVER};
use std::fs;
use std::hash::{DefaultHasher, Hash, Hasher};
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::time::{Duration, SystemTime};

/// What may be opened with the system's own app. The rest, a program for example, can only
/// be saved. Same list as lib/moodle/files.ts.
pub const OPENABLE: &[&str] = &[
    "pdf", "doc", "docx", "odt", "rtf", "txt", "md", "xls", "xlsx", "ods", "csv", "ppt", "pptx", "odp", "png", "jpg", "jpeg", "gif", "webp", "heic", "bmp", "mp3", "m4a", "wav", "ogg", "mp4", "m4v", "mov",
    "webm", "mkv", "zip", "rar", "7z",
];

/// Moodle's door for apps: it takes the session in the body, so it is never part of an address.
const DOOR: &str = "/webservice/pluginfile.php/";
const BIGGEST: u64 = 1024 * 1024 * 1024;
const BIGGEST_PICTURE: u64 = 40 * 1024 * 1024;
const KEPT: Duration = Duration::from_secs(30 * 24 * 60 * 60);

const UNREACHED: &str = "No se pudo conectar a Moodle";
const EXPIRED: &str = "La sesión de Moodle caducó: vuelve a conectar Moodle.";
const UNCONNECTED: &str = "Moodle no está conectado.";
pub const FULL: &str = "No queda espacio en el disco.";
pub const STOPPED: &str = "Se detuvo.";

/// Trouble that isn't this file's: the next one would find the same.
#[cfg(any(desktop, test))]
pub fn is_general(error: &str) -> bool {
    [UNREACHED, EXPIRED, UNCONNECTED, FULL, STOPPED].iter().any(|e| error.starts_with(e))
}

/// What went wrong while writing, in words.
#[cfg(desktop)]
pub fn trouble(e: std::io::Error) -> String {
    match e.kind() {
        ErrorKind::StorageFull | ErrorKind::QuotaExceeded => FULL.into(),
        ErrorKind::PermissionDenied | ErrorKind::ReadOnlyFilesystem => "No hay permiso para escribir en esa carpeta.".into(),
        _ => format!("No se pudo escribir en el disco ({e})."),
    }
}

#[derive(serde::Deserialize)]
pub struct Wanted {
    url: String,
    pub name: String,
    /// When it last changed. A newer version is another file; without it, it is fetched every time.
    at: Option<u64>,
}

/// The file in the cache, fetched if it isn't there yet. `root` belongs to this module.
pub fn fetch(paths: &Paths, root: &Path, f: &Wanted) -> Result<PathBuf, String> {
    let url = moodle_file(&f.url).ok_or("Ese archivo no está en Moodle.")?;
    let mut key = DefaultHasher::new();
    (url.as_str(), f.at).hash(&mut key);
    let to = root.join(format!("{:016x}", key.finish())).join(safe_name(&f.name));
    if f.at.is_some() && to.is_file() {
        return Ok(to);
    }
    let token = net::read_token(paths).ok_or(UNCONNECTED)?;
    prune(root, SystemTime::now());
    keep(net::moodle_agents(), &url.as_str().replacen(MOODLE, SERVER, 1), &token, &to)?;
    Ok(to)
}

/// Downloads into the cache. Only to read: changes made to that copy would be lost with it.
fn keep(agents: &[ureq::Agent], url: &str, token: &str, to: &Path) -> Result<(), String> {
    let (dir, name) = to.parent().zip(to.file_name()).ok_or("ruta no válida")?;
    private_folder(dir)?;
    let part = dir.join(part_name());
    let going = AtomicBool::new(false);
    download(agents, url, token, &Target { name: &name.to_string_lossy(), part: &part, private: true, stop: &going })?;
    read_only(&part).and_then(|()| fs::rename(&part, to)).map_err(|e| {
        let _ = fs::remove_file(&part);
        e.to_string()
    })
}

/// Downloads for a folder of the student's, as `part`: a file like any other, still without its name.
#[cfg(desktop)]
pub fn bring(paths: &Paths, url: &str, name: &str, part: &Path, stop: &AtomicBool) -> Result<(), String> {
    let url = moodle_file(url).ok_or("Ese archivo no está en Moodle.")?;
    let token = net::read_token(paths).ok_or(UNCONNECTED)?;
    download(net::moodle_agents(), &url.as_str().replacen(MOODLE, SERVER, 1), &token, &Target { name, part, private: false, stop })
}

/// For a file that isn't whole yet. Hidden, and different every time.
pub fn part_name() -> String {
    static NEXT: AtomicU32 = AtomicU32::new(0);
    format!(".ace-{}-{}.part", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed))
}

/// A picture inside a text: its bytes, if it really is a picture.
pub fn picture(paths: &Paths, root: &Path, f: &Wanted) -> Result<Vec<u8>, String> {
    let path = fetch(paths, root, f)?;
    if fs::metadata(&path).map_err(|e| e.to_string())?.len() > BIGGEST_PICTURE {
        return Err("La imagen es demasiado grande.".into());
    }
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    if is_picture(&bytes) { Ok(bytes) } else { Err("Eso no es una imagen.".into()) }
}

fn is_picture(b: &[u8]) -> bool {
    b.starts_with(b"\x89PNG") || b.starts_with(&[0xff, 0xd8, 0xff]) || b.starts_with(b"GIF8") || b.starts_with(b"BM") || (b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP"))
}

/// The session goes only to Moodle, and only for files.
fn moodle_file(url: &str) -> Option<tauri::Url> {
    let url = tauri::Url::parse(url).ok()?;
    let home = tauri::Url::parse(MOODLE).ok()?;
    (url.origin() == home.origin() && url.username().is_empty() && url.password().is_none() && url.path().starts_with(DOOR)).then_some(url)
}

pub fn can_open(name: &str) -> bool {
    let end = Path::new(name).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    OPENABLE.contains(&end.as_str())
}

/// Letters that change how a name reads without being seen: "gpj.exe" can pass for "exe.jpg".
fn unseen(c: char) -> bool {
    c.is_control() || matches!(c, '\u{61c}' | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}')
}

/// A name that can only be a name: no folders, nothing hidden, and it fits in any disk.
pub fn safe_name(name: &str) -> String {
    const ROOM: usize = 180;
    let clean: String = name.chars().filter(|c| !unseen(*c)).map(|c| if "/\\:*?\"<>|".contains(c) { '_' } else { c }).collect();
    let clean = clean.trim().trim_start_matches('.').trim_end_matches(['.', ' ']);
    if clean.is_empty() {
        return "archivo".into();
    }
    if clean.len() <= ROOM {
        return clean.into();
    }
    let end = clean.rfind('.').filter(|i| clean.len() - i <= 12).map_or("", |i| &clean[i..]);
    let mut cut = ROOM - end.len();
    while !clean.is_char_boundary(cut) {
        cut -= 1;
    }
    format!("{}{end}", clean[..cut].trim_end())
}

/// How a download is left: whole in `part`, or not at all.
struct Target<'a> {
    /// Its own name, that says what to expect.
    name: &'a str,
    part: &'a Path,
    private: bool,
    stop: &'a AtomicBool,
}

/// Reads until someone says to stop.
struct Until<'a, R>(R, &'a AtomicBool);
impl<R: Read> Read for Until<'_, R> {
    fn read(&mut self, some: &mut [u8]) -> std::io::Result<usize> {
        if self.1.load(Ordering::Relaxed) { Err(std::io::Error::other(STOPPED)) } else { self.0.read(some) }
    }
}

fn download(agents: &[ureq::Agent], url: &str, token: &str, to: &Target) -> Result<(), String> {
    let mut last = String::new();
    for agent in agents {
        // Big files may take long, but never half a minute without anything arriving.
        let request = agent.post(url).config().timeout_global(None).timeout_connect(Some(Duration::from_secs(20))).timeout_per_read(Some(Duration::from_secs(30)));
        match request.max_redirects(0).max_redirects_will_error(false).http_status_as_error(false).build().send_form([("token", token)]) {
            Ok(mut answer) => {
                let status = answer.status().as_u16();
                return receive(status, answer.body_mut().with_config().limit(BIGGEST).reader(), to);
            }
            Err(e) => last = e.to_string(),
        }
    }
    Err(format!("{UNREACHED} ({last})."))
}

fn receive(status: u16, body: impl Read, to: &Target) -> Result<(), String> {
    let mut body = Until(body, to.stop);
    let broken = |e: std::io::Error| {
        if to.stop.load(Ordering::Relaxed) {
            return STOPPED.into();
        }
        if matches!(e.kind(), ErrorKind::StorageFull | ErrorKind::QuotaExceeded) { FULL.into() } else { format!("El archivo no llegó completo ({e}).") }
    };
    let mut head = Vec::new();
    body.by_ref().take(4096).read_to_end(&mut head).map_err(broken)?;
    if let Some(no) = refusal(status, &head, Path::new(to.name)) {
        return Err(no);
    }
    write_all(to.part, to.private, &head, &mut body).map_err(|e| {
        let _ = fs::remove_file(to.part);
        broken(e)
    })
}

fn write_all(to: &Path, private: bool, head: &[u8], rest: &mut impl Read) -> std::io::Result<()> {
    let mut how = fs::OpenOptions::new();
    how.write(true).create_new(true);
    #[cfg(unix)]
    if private {
        std::os::unix::fs::OpenOptionsExt::mode(&mut how, 0o600);
    }
    let mut file = how.open(to)?;
    file.write_all(head)?;
    std::io::copy(rest, &mut file)?;
    file.sync_all()
}

/// A copy that only this person can read, whole on the disk.
#[cfg(desktop)]
pub fn copy(from: &mut fs::File, to: &Path) -> std::io::Result<()> {
    write_all(to, true, &[], from)
}

/// Moodle says no with a short JSON, and a login page is not the file either.
fn refusal(status: u16, head: &[u8], to: &Path) -> Option<String> {
    let text = String::from_utf8_lossy(head);
    let text = text.trim_start_matches('\u{feff}').trim_start();
    if text.starts_with('{') && text.contains("\"errorcode\"") {
        let error: serde_json::Value = serde_json::from_str(text).unwrap_or_default();
        return Some(match error["errorcode"].as_str() {
            Some("invalidtoken") => EXPIRED.into(),
            Some("filenotfound") => "Moodle ya no tiene ese archivo.".into(),
            _ => format!("Moodle no dio el archivo: {}", error["error"].as_str().unwrap_or("sin explicación")),
        });
    }
    match status {
        200..=299 => {}
        404 => return Some("Moodle ya no tiene ese archivo.".into()),
        401 | 403 => return Some("Moodle no te deja ver ese archivo.".into()),
        _ => return Some(format!("Moodle no dio el archivo (respuesta {status}).")),
    }
    let start = text.get(..text.floor_char_boundary(200)).unwrap_or("").to_lowercase();
    let is_page = ["<!doctype html", "<html", "<head", "<?xml"].iter().any(|t| start.starts_with(t)) && start.contains("html");
    let expected = to.extension().is_some_and(|e| ["html", "htm", "xhtml"].contains(&e.to_string_lossy().to_lowercase().as_str()));
    (is_page && !expected).then(|| "Moodle respondió con una página en lugar del archivo.".into())
}

/// Nobody else on this computer can look inside.
pub fn private_folder(dir: &Path) -> Result<(), String> {
    let mut how = fs::DirBuilder::new();
    how.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut how, 0o700);
    how.create(dir).map_err(|e| e.to_string())
}

pub fn read_only(file: &Path) -> std::io::Result<()> {
    let mut how = fs::metadata(file)?.permissions();
    how.set_readonly(true);
    fs::set_permissions(file, how)
}

/// Copies nobody opened again in a month. They are still in Moodle.
fn prune(root: &Path, now: SystemTime) {
    for entry in fs::read_dir(root).into_iter().flatten().flatten() {
        let old = entry.metadata().and_then(|m| m.modified()).is_ok_and(|at| now.duration_since(at).is_ok_and(|age| age > KEPT));
        if old && entry.file_type().is_ok_and(|t| t.is_dir()) {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

/// Every copy, at once. For when the student deletes what this device keeps.
pub fn forget(root: &Path) -> Result<(), String> {
    match fs::remove_dir_all(root) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    /// A folder of its own for each test, gone at the end.
    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("ace-files-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Folder(dir)
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// A server that answers once with exactly these bytes, and says what it was asked.
    fn serve(answer: Vec<u8>) -> (String, std::thread::JoinHandle<String>) {
        let door = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/webservice/pluginfile.php/1/a.pdf", door.local_addr().unwrap());
        let heard = std::thread::spawn(move || {
            let (mut line, _) = door.accept().unwrap();
            let mut asked = String::new();
            let mut some = [0; 2048];
            while !asked.ends_with("token=secreto") {
                let n = line.read(&mut some).unwrap();
                assert!(n > 0, "the session never came: {asked}");
                asked.push_str(&String::from_utf8_lossy(&some[..n]));
            }
            line.write_all(&answer).unwrap();
            asked
        });
        (url, heard)
    }

    fn answer(head: &str, body: &[u8]) -> Vec<u8> {
        [format!("HTTP/1.1 {head}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", body.len()).as_bytes(), body].concat()
    }

    fn get(answer: Vec<u8>, to: &Path) -> (Result<(), String>, String) {
        let (url, heard) = serve(answer);
        let result = keep(&[ureq::Agent::new_with_defaults()], &url, "secreto", to);
        (result, heard.join().unwrap())
    }

    #[test]
    fn a_file_arrives_whole_and_the_session_stays_out_of_the_address() {
        let dir = Folder::new("whole");
        let to = dir.0.join("x/Guía.pdf");
        let body: Vec<u8> = b"%PDF-1.7 ".iter().copied().chain((0..50_000u32).map(|i| i as u8)).collect();
        let (result, asked) = get(answer("200 OK", &body), &to);
        assert_eq!(result, Ok(()));
        assert_eq!(fs::read(&to).unwrap(), body);
        assert!(asked.starts_with("POST /webservice/pluginfile.php/1/a.pdf HTTP/1.1\r\n"), "{asked}");
        assert_eq!(fs::read_dir(to.parent().unwrap()).unwrap().count(), 1, "nothing half-done is left");
        assert!(fs::metadata(&to).unwrap().permissions().readonly());
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&fs::metadata(to.parent().unwrap()).unwrap().permissions()) & 0o777, 0o700);
    }

    #[test]
    fn what_is_not_the_file_is_never_kept() {
        let dir = Folder::new("not");
        let to = dir.0.join("a.pdf");
        let mut cut = answer("200 OK", &[b'x'; 9000]);
        cut.truncate(5000);
        for (bad, says) in [
            (cut, "completo"),
            (answer("200 OK", br#"{"error":"Token no valido","errorcode":"invalidtoken","stacktrace":null}"#), "caducó"),
            (answer("404 Not Found", br#"{"error":"No","errorcode":"filenotfound"}"#), "ya no tiene"),
            (answer("200 OK", br#"{"error":"Curso oculto","errorcode":"requireloginerror"}"#), "Curso oculto"),
            (answer("200 OK", b"\n<!DOCTYPE html>\n<html><title>Entrar</title>"), "una página"),
            (answer("303 See Other\r\nlocation: https://example.com/login", b""), "respuesta 303"),
            (answer("403 Forbidden", b""), "no te deja"),
        ] {
            let error = get(bad, &to).0.unwrap_err();
            assert!(error.contains(says), "{says}: {error}");
            assert!(!to.exists());
            assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 0, "{says}");
        }
        let nobody = keep(&[ureq::Agent::new_with_defaults()], "http://127.0.0.1:1/webservice/pluginfile.php/1", "secreto", &to).unwrap_err();
        assert!(nobody.starts_with("No se pudo conectar") && is_general(&nobody));
    }

    #[test]
    fn a_download_can_be_stopped_and_leaves_nothing() {
        let dir = Folder::new("stop");
        let (part, stop) = (dir.0.join(part_name()), AtomicBool::new(false));
        struct Endless<'a>(&'a AtomicBool, usize);
        impl Read for Endless<'_> {
            fn read(&mut self, some: &mut [u8]) -> std::io::Result<usize> {
                self.1 += some.len();
                self.0.store(self.1 > 200_000, Ordering::Relaxed);
                some.fill(b'x');
                Ok(some.len())
            }
        }
        let result = receive(200, Endless(&stop, 0), &Target { name: "a.pdf", part: &part, private: false, stop: &stop });
        assert_eq!(result, Err(STOPPED.into()));
        assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 0);
    }

    #[test]
    fn a_page_is_fine_when_a_page_was_asked_for() {
        assert_eq!(refusal(200, b"<html></html>", Path::new("tema.html")), None);
        assert_eq!(refusal(200, b"{\"nodes\":[]}", Path::new("datos.json")), None);
        assert_eq!(refusal(200, b"<?xml version=\"1.0\"?><svg></svg>", Path::new("a.svg")), None);
        assert_eq!(refusal(200, "\u{e1}".repeat(3000).as_bytes(), Path::new("a.txt")), None);
    }

    #[test]
    fn the_session_only_goes_to_moodles_files() {
        assert!(moodle_file(&format!("{MOODLE}/webservice/pluginfile.php/9/mod_assign/intro/0/a%20b.pdf")).is_some());
        for no in [
            "https://moodle.ulatina.edu.pa/login/index.php",
            "https://moodle.ulatina.edu.pa/webservice/pluginfile.php/../../login",
            "http://moodle.ulatina.edu.pa/webservice/pluginfile.php/1",
            "https://moodle.ulatina.edu.pa.evil.com/webservice/pluginfile.php/1",
            "https://moodle.ulatina.edu.pa:8443/webservice/pluginfile.php/1",
            "https://x@moodle.ulatina.edu.pa/webservice/pluginfile.php/1",
            "file:///etc/passwd",
            "",
        ] {
            assert!(moodle_file(no).is_none(), "{no}");
        }
    }

    #[test]
    fn a_name_can_only_be_a_name() {
        for (raw, name) in [
            ("Guía 1.pdf", "Guía 1.pdf"),
            ("../../.bashrc", "_.._.bashrc"),
            ("C:\\a\\b.docx", "C__a_b.docx"),
            ("..", "archivo"),
            (" . ", "archivo"),
            ("a\u{202e}fdp.exe", "afdp.exe"),
            ("uno\ndos.pdf", "unodos.pdf"),
            ("nota.pdf. ", "nota.pdf"),
        ] {
            assert_eq!(safe_name(raw), name, "{raw:?}");
        }
        let long = safe_name(&format!("{}.docx", "ñ".repeat(300)));
        assert!(long.len() <= 180 && long.ends_with("ñ.docx"), "{long}");
        assert!(!can_open(&safe_name("tarea.pdf\u{202e}.exe")));
        assert!(can_open("Tarea.PDF") && !can_open("tarea") && !can_open("macro.docm"));
    }

    #[test]
    fn only_old_copies_go() {
        let dir = Folder::new("prune");
        let copy = dir.0.join("abc");
        fs::create_dir_all(&copy).unwrap();
        fs::write(copy.join("a.pdf"), "x").unwrap();
        read_only(&copy.join("a.pdf")).unwrap();
        prune(&dir.0, SystemTime::now());
        assert!(copy.exists());
        prune(&dir.0, SystemTime::now() + KEPT + Duration::from_secs(60));
        assert!(!copy.exists());
        assert_eq!((forget(&dir.0), forget(&dir.0)), (Ok(()), Ok(())));
    }

    #[test]
    fn only_pictures_are_shown_as_pictures() {
        for yes in [&b"\x89PNG\r\n"[..], &[0xff, 0xd8, 0xff, 0xe0], b"GIF89a", b"RIFF\0\0\0\0WEBPVP8 "] {
            assert!(is_picture(yes));
        }
        for no in [&b"<svg onload=x>"[..], b"%PDF", b"RIFF\0\0\0\0WAVE", b""] {
            assert!(!is_picture(no));
        }
    }
}
