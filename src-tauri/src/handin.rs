//! Handing in files: the ones the student chose, which wait on this device until they are
//! sent, and their trip to Moodle. They only travel to a draft area, that nobody else sees
//! until it is saved; when and what to save is decided in lib/moodle/handIn.ts.

use crate::files::{self, private_folder, read_only, safe_name};
use crate::net::{self, Paths, SERVER};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::{self, File};
use std::hash::{BuildHasher, Hasher};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

// ---------------------------------------------------------------- waiting on this device

/// Files nobody sent in two months. They are copies: the student still has their own.
const KEPT: Duration = Duration::from_secs(60 * 24 * 60 * 60);

#[derive(Serialize, Debug, PartialEq)]
pub struct Waiting {
    name: String,
    bytes: u64,
    at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    from: Option<Origin>,
}

/// The file of the assignment's folder that one of these is a copy of, as it was then. It is
/// written down next to the copy, so that both go away together.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Origin {
    /// Inside that folder.
    path: String,
    bytes: u64,
    at: u64,
}

fn origin_of(file: &Path) -> PathBuf {
    file.with_file_name(format!(".{}.from", file.file_name().unwrap_or_default().to_string_lossy()))
}

/// The name a file will have in Moodle, which drops these characters. lib/moodle/files.ts does the same.
fn moodle_name(name: &str) -> String {
    safe_name(&name.chars().filter(|c| !c.is_control() && !"&<>\"`|':\\/".contains(*c)).collect::<String>())
}

fn place(root: &Path, cmid: u64) -> PathBuf {
    root.join(cmid.to_string())
}

/// How big it is and when it changed.
fn seen(path: &Path) -> Option<(u64, u64)> {
    let about = fs::metadata(path).ok().filter(|m| m.is_file())?;
    Some((about.len(), about.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64))
}

fn waiting(path: &Path) -> Option<Waiting> {
    let (bytes, at) = seen(path)?;
    let from = fs::read(origin_of(path)).ok().and_then(|b| serde_json::from_slice(&b).ok());
    Some(Waiting { name: path.file_name()?.to_str()?.into(), bytes, at, from })
}

/// Everything that waits, by assignment and in the order it was added.
pub fn list(root: &Path, now: SystemTime) -> Vec<(u64, Vec<Waiting>)> {
    let mut all = Vec::new();
    for folder in fs::read_dir(root).into_iter().flatten().flatten() {
        let Some(cmid) = folder.file_name().to_str().and_then(|n| n.parse().ok()) else { continue };
        let mut files = Vec::new();
        for file in fs::read_dir(folder.path()).into_iter().flatten().flatten() {
            let old = file.metadata().and_then(|m| m.modified()).is_ok_and(|at| now.duration_since(at).is_ok_and(|age| age > KEPT));
            let half = file.file_name().to_string_lossy().starts_with('.');
            if old {
                let _ = fs::remove_file(file.path());
            } else if !half {
                files.extend(waiting(&file.path()));
            }
        }
        files.sort_by(|a, b| (a.at, &a.name).cmp(&(b.at, &b.name)));
        if files.is_empty() {
            // Only goes if it is empty: a file may be arriving.
            let _ = fs::remove_dir(folder.path());
        } else {
            all.push((cmid, files));
        }
    }
    all
}

#[derive(Deserialize)]
pub struct Piece {
    cmid: u64,
    name: String,
    /// How much came before this piece.
    from: u64,
    base64: String,
    last: bool,
}

/// The page hands a file over in pieces. It counts only when it is whole.
pub fn add(root: &Path, p: &Piece) -> Result<Option<Waiting>, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(&p.base64).map_err(|e| e.to_string())?;
    let (dir, name) = (place(root, p.cmid), moodle_name(&p.name));
    private_folder(&dir)?;
    let part = dir.join(format!(".{name}.part"));
    let done = (|| {
        let mut how = fs::OpenOptions::new();
        how.write(true).create(p.from == 0).truncate(p.from == 0).append(p.from > 0);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut how, 0o600);
        let mut file = how.open(&part)?;
        if file.metadata()?.len() != p.from {
            return Err(std::io::Error::other("los pedazos no coinciden"));
        }
        file.write_all(&bytes)?;
        if p.last {
            file.sync_all()?;
            // Looking at it can't change what is going to be sent.
            read_only(&part)?;
            let _ = fs::remove_file(origin_of(&dir.join(&name)));
            fs::rename(&part, dir.join(&name))?;
        }
        Ok(())
    })();
    if let Err(e) = done {
        let _ = fs::remove_file(&part);
        return Err(format!("No se pudo guardar el archivo en este dispositivo ({e})."));
    }
    Ok(if p.last { waiting(&dir.join(&name)) } else { None })
}

/// A program that saves takes a moment, and half a file is not the student's work.
#[cfg(desktop)]
const SETTLED: Duration = Duration::from_millis(1200);
#[cfg(desktop)]
const SAVING: &str = "Ese archivo se está guardando todavía. Espera un momento.";

/// A copy of a file of this computer, as it is now. `path` is what the assignment's folder calls it, when it is there.
#[cfg(desktop)]
pub fn take(root: &Path, cmid: u64, name: &str, path: Option<&str>, file: &Path) -> Result<Waiting, String> {
    const GONE: &str = "Ese archivo ya no está en la carpeta.";
    let (dir, name) = (place(root, cmid), moodle_name(name));
    private_folder(&dir)?;
    let patience = Instant::now() + SETTLED * 4;
    let still = |at: u64| UNIX_EPOCH.checked_add(Duration::from_millis(at)).and_then(|at| at.elapsed().ok()).is_none_or(|age| age >= SETTLED);
    let part = dir.join(files::part_name());
    let done = loop {
        let was = seen(file).ok_or(GONE)?;
        if !still(was.1) && Instant::now() < patience {
            std::thread::sleep(Duration::from_millis(150));
            continue;
        }
        let mut from = File::open(file).map_err(|e| format!("No se pudo leer el archivo ({e})."))?;
        if let Err(e) = files::copy(&mut from, &part) {
            break Err(files::trouble(e));
        }
        if seen(file) == Some(was) && seen(&part).is_some_and(|(bytes, _)| bytes == was.0) {
            break Ok(path.map(|path| Origin { path: path.into(), bytes: was.0, at: was.1 }));
        }
        let _ = fs::remove_file(&part);
        if Instant::now() >= patience {
            break Err(SAVING.into());
        }
    };
    let to = dir.join(&name);
    let put = done.and_then(|origin| {
        read_only(&part).map_err(files::trouble)?;
        let _ = fs::remove_file(origin_of(&to));
        fs::rename(&part, &to).map_err(files::trouble)?;
        if let Some(origin) = origin {
            // Without it, it is a copy like any other: it only stops following the original.
            let _ = fs::write(origin_of(&to), serde_json::to_vec(&origin).unwrap_or_default());
        }
        waiting(&to).ok_or_else(|| GONE.into())
    });
    if put.is_err() {
        let _ = fs::remove_file(&part);
    }
    put
}

/// The path of a file that waits. The name can only be a name.
pub fn find(root: &Path, cmid: u64, name: &str) -> Result<PathBuf, String> {
    let path = place(root, cmid).join(moodle_name(name));
    if path.is_file() { Ok(path) } else { Err("Ese archivo ya no está en este dispositivo.".into()) }
}

pub fn remove(root: &Path, cmid: u64, name: &str) -> Result<(), String> {
    let path = place(root, cmid).join(moodle_name(name));
    let _ = fs::remove_file(origin_of(&path));
    match fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

/// Everything that waits for one assignment, once Moodle has it.
pub fn clear(root: &Path, cmid: u64) -> Result<(), String> {
    files::forget(&place(root, cmid))
}

// ---------------------------------------------------------------- the trip

/// One of the files that wait, or one that is already in Moodle and stays: saving replaces
/// them all, so that one goes up again too.
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    Waiting { cmid: u64, name: String },
    Moodle { file: files::Wanted, folder: String },
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Uploaded {
    /// The draft area: the next file goes to the same one.
    area: u64,
    name: String,
    bytes: u64,
}

static STOP: AtomicBool = AtomicBool::new(false);
const STOPPED: &str = "Se detuvo la subida.";

pub fn stop() {
    STOP.store(true, Ordering::Relaxed);
}

pub fn upload(paths: &Paths, cache: &Path, outbox: &Path, from: &Source, area: u64, told: impl FnMut(u64)) -> Result<Uploaded, String> {
    STOP.store(false, Ordering::Relaxed);
    let (path, name, folder) = match from {
        Source::Waiting { cmid, name } => (find(outbox, *cmid, name)?, name.as_str(), "/"),
        Source::Moodle { file, folder } => (files::fetch(paths, cache, file)?, file.name.as_str(), folder.as_str()),
    };
    if STOP.load(Ordering::Relaxed) {
        return Err(STOPPED.into());
    }
    let token = net::read_token(paths).ok_or("Moodle no está conectado.")?;
    let area = area.to_string();
    let fields = [("token", token.as_str()), ("filearea", "draft"), ("itemid", &area), ("filepath", folder)];
    send(net::moodle_agent(), &format!("{SERVER}/webservice/upload.php"), &fields, &path, name, &STOP, told)
}

/// What goes up, read from the disk little by little.
struct Trip<'a, R, F> {
    body: R,
    /// What isn't the file itself doesn't count.
    extra: u64,
    bytes: u64,
    read: u64,
    stop: &'a AtomicBool,
    told: F,
    last: Instant,
}

impl<R: Read, F: FnMut(u64)> Read for Trip<'_, R, F> {
    fn read(&mut self, to: &mut [u8]) -> std::io::Result<usize> {
        if self.stop.load(Ordering::Relaxed) {
            return Err(std::io::Error::other(STOPPED));
        }
        let n = self.body.read(to)?;
        self.read += n as u64;
        // The end is always told: from there on it is Moodle that takes its time.
        if self.last.elapsed() > Duration::from_millis(120) || self.read == self.extra + self.bytes {
            self.last = Instant::now();
            (self.told)(self.read.saturating_sub(self.extra).min(self.bytes));
        }
        Ok(n)
    }
}

fn send(agent: &ureq::Agent, url: &str, fields: &[(&str, &str)], path: &Path, name: &str, stop: &AtomicBool, mut told: impl FnMut(u64)) -> Result<Uploaded, String> {
    let file = File::open(path).map_err(|e| format!("No se pudo leer el archivo ({e})."))?;
    let bytes = file.metadata().map_err(|e| e.to_string())?.len();
    let random = std::hash::RandomState::new();
    let boundary = format!("----ace{:016x}{:016x}", random.build_hasher().finish(), std::hash::RandomState::new().hash_one(bytes));
    let plain = |text: &str| text.chars().filter(|c| !c.is_control() && *c != '"' && *c != '\\').collect::<String>();
    let mut head = String::new();
    for (key, value) in fields {
        head += &format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{key}\"\r\n\r\n{}\r\n", plain(value));
    }
    head += &format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file_1\"; filename=\"{}\"\r\nContent-Type: application/octet-stream\r\n\r\n", plain(name));
    let tail = format!("\r\n--{boundary}--\r\n");
    let extra = head.len() as u64;
    let length = extra + bytes + tail.len() as u64;
    let body = head.as_bytes().chain(file.take(bytes)).chain(tail.as_bytes());
    let mut trip = Trip { body, extra, bytes, read: 0, stop, told: &mut told, last: Instant::now() };

    // A slow connection may take many minutes, but never half a minute without moving. At the
    // end Moodle looks for viruses in it before answering.
    let request = agent.post(url).config().timeout_global(None).timeout_connect(Some(Duration::from_secs(20))).timeout_per_write(Some(Duration::from_secs(45)));
    let request = request.timeout_recv_response(Some(Duration::from_secs(180))).max_redirects(0).max_redirects_will_error(false).http_status_as_error(false).build();
    let answer = request
        .header("content-type", format!("multipart/form-data; boundary={boundary}"))
        .header("content-length", length.to_string())
        .send(ureq::SendBody::from_reader(&mut trip));
    if stop.load(Ordering::Relaxed) {
        return Err(STOPPED.into());
    }
    let mut answer = answer.map_err(|e| format!("No se pudo conectar a Moodle ({e})."))?;
    let text = answer.body_mut().with_config().limit(1024 * 1024).read_to_string().unwrap_or_default();
    let up = read_answer(answer.status().as_u16(), &text)?;
    if up.bytes != bytes {
        return Err("El archivo no llegó completo a Moodle.".into());
    }
    told(bytes);
    Ok(up)
}

/// upload.php answers with a list of files, where one can be an error, or with an error.
fn read_answer(status: u16, text: &str) -> Result<Uploaded, String> {
    const BIG: &str = "Moodle no acepta un archivo tan grande.";
    let json: Value = serde_json::from_str(text).unwrap_or_default();
    let one = if json.is_array() { &json[0] } else { &json };
    let code = one["errorcode"].as_str().or(one["errortype"].as_str());
    if let Some(code) = code {
        return Err(match code {
            "invalidtoken" => "La sesión de Moodle caducó: vuelve a conectar Moodle.".into(),
            "fileoversized" | "upload_error_ini_size" | "upload_error_form_size" => BIG.into(),
            "userquotalimit" => "No queda espacio para ese archivo en tu cuenta de Moodle.".into(),
            _ => format!("Moodle no aceptó el archivo: {}", one["error"].as_str().unwrap_or(code)),
        });
    }
    let number = |v: &Value| v.as_u64().or_else(|| v.as_str()?.parse().ok());
    match (number(&one["itemid"]), one["filename"].as_str(), number(&one["filesize"])) {
        (Some(area), Some(name), Some(bytes)) if area > 0 => Ok(Uploaded { area, name: name.into(), bytes }),
        _ if status == 413 => Err(BIG.into()),
        _ if !(200..300).contains(&status) => Err(format!("Moodle no aceptó el archivo (respuesta {status}).")),
        _ => Err("Moodle respondió algo inesperado.".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    use std::net::TcpListener;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("ace-handin-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            Folder(dir)
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn piece(cmid: u64, name: &str, from: u64, bytes: &[u8], last: bool) -> Piece {
        Piece { cmid, name: name.into(), from, base64: base64::engine::general_purpose::STANDARD.encode(bytes), last }
    }
    fn names(root: &Path, now: SystemTime) -> Vec<(u64, Vec<String>)> {
        list(root, now).into_iter().map(|(c, f)| (c, f.into_iter().map(|w| w.name).collect())).collect()
    }

    #[test]
    fn a_file_counts_when_it_is_whole() {
        let dir = Folder::new("whole");
        let now = SystemTime::now();
        assert_eq!(add(&dir.0, &piece(7, "Taller.pdf", 0, b"uno ", false)), Ok(None));
        assert!(names(&dir.0, now).is_empty(), "half a file isn't there");
        let done = add(&dir.0, &piece(7, "Taller.pdf", 4, b"dos", true)).unwrap().unwrap();
        assert_eq!((done.name.as_str(), done.bytes), ("Taller.pdf", 7));
        let path = find(&dir.0, 7, "Taller.pdf").unwrap();
        assert_eq!(fs::read(&path).unwrap(), b"uno dos");
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&fs::metadata(&path).unwrap().permissions()) & 0o777, 0o400);

        // A piece out of its place spoils the copy, never the file that was there.
        assert!(add(&dir.0, &piece(7, "Taller.pdf", 0, b"nuevo", false)).is_ok());
        assert!(add(&dir.0, &piece(7, "Taller.pdf", 99, b"x", true)).is_err());
        assert_eq!(fs::read(&path).unwrap(), b"uno dos");
        assert!(add(&dir.0, &piece(7, "Taller.pdf", 0, b"corregido", true)).is_ok());
        assert_eq!(fs::read(&path).unwrap(), b"corregido");
        assert_eq!(fs::read_dir(dir.0.join("7")).unwrap().count(), 1);
    }

    #[cfg(desktop)]
    #[test]
    fn one_of_the_folder_is_copied_as_it_is_now() {
        let dir = Folder::new("take");
        let (root, work) = (dir.0.join("outbox"), dir.0.join("My Work"));
        fs::create_dir_all(&work).unwrap();
        let mine = work.join("Taller: 1.pdf");
        let ago = |seconds: u64| SystemTime::now() - Duration::from_secs(seconds);
        let save = |bytes: &[u8], at: SystemTime| {
            fs::write(&mine, bytes).unwrap();
            File::options().write(true).open(&mine).unwrap().set_modified(at).unwrap();
        };
        let path = "My Work/Taller: 1.pdf";
        let copy = || take(&root, 7, "Taller: 1.pdf", Some(path), &mine);
        save(b"uno", ago(60));
        let first = copy().unwrap();
        assert_eq!((first.name.as_str(), first.bytes), ("Taller 1.pdf", 3), "named as Moodle will name it");
        assert_eq!(first.from, Some(Origin { path: path.into(), bytes: 3, at: seen(&mine).unwrap().1 }));
        assert_eq!(list(&root, SystemTime::now()), [(7, vec![first])], "it is remembered, and what is hidden isn't a file to hand in");
        let there = find(&root, 7, "Taller 1.pdf").unwrap();
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&fs::metadata(&there).unwrap().permissions()) & 0o777, 0o400);

        // The student goes on working: the copy changes only when it is asked for.
        save(b"corregido", ago(30));
        assert_eq!(fs::read(&there).unwrap(), b"uno");
        assert_eq!(copy().unwrap().from.unwrap().bytes, 9);
        assert_eq!(fs::read(&there).unwrap(), b"corregido");

        // From somewhere else in the computer, it follows nothing, even with the name of one that did.
        assert_eq!(take(&root, 7, "Taller: 1.pdf", None, &mine).unwrap().from, None);
        assert!(!origin_of(&there).exists());

        // Just saved: it waits until nobody writes to it.
        save(b"a med", SystemTime::now());
        let writer = std::thread::spawn({
            let mine = mine.clone();
            move || {
                std::thread::sleep(Duration::from_millis(500));
                fs::write(mine, b"a medias ya no").unwrap();
            }
        });
        copy().unwrap();
        writer.join().unwrap();
        assert_eq!(fs::read(&there).unwrap(), b"a medias ya no");

        // One chosen in the system's window, with the same name, is no longer a copy of that one.
        add(&root, &piece(7, "Taller 1.pdf", 0, b"otro", true)).unwrap();
        assert_eq!(waiting(&there).unwrap().from, None);
        copy().unwrap();
        fs::remove_file(&mine).unwrap();
        assert_eq!(copy().unwrap_err(), "Ese archivo ya no está en la carpeta.");
        assert_eq!(fs::read(&there).unwrap(), b"a medias ya no", "what was copied stays");
        remove(&root, 7, "Taller 1.pdf").unwrap();
        assert_eq!(fs::read_dir(root.join("7")).unwrap().count(), 0, "nothing is left behind");
    }

    #[test]
    fn each_assignment_has_its_own() {
        let dir = Folder::new("own");
        for (cmid, name) in [(7, "a.pdf"), (8, "b.pdf"), (8, "../../I&D: 'c'.pdf")] {
            add(&dir.0, &piece(cmid, name, 0, b"x", true)).unwrap();
        }
        let mut all = names(&dir.0, SystemTime::now());
        all.sort();
        assert_eq!(all[0], (7, vec!["a.pdf".into()]));
        assert_eq!(all[1].1.iter().find(|n| n.contains('D')).unwrap(), "ID c.pdf", "named as Moodle will name it, and inside its folder");
        remove(&dir.0, 8, "b.pdf").unwrap();
        remove(&dir.0, 8, "b.pdf").unwrap();
        assert!(find(&dir.0, 8, "b.pdf").is_err() && find(&dir.0, 7, "../8/ID c.pdf").is_err());
        clear(&dir.0, 8).unwrap();
        assert_eq!(names(&dir.0, SystemTime::now()).len(), 1);
        assert!(names(&dir.0, SystemTime::now() + KEPT + Duration::from_secs(9)).is_empty(), "nobody sent it in two months");
        assert!(!dir.0.join("7/a.pdf").exists());
    }

    /// A server that takes one request, whole, and answers.
    fn serve(answer: String) -> (String, std::thread::JoinHandle<Vec<u8>>) {
        let door = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/webservice/upload.php", door.local_addr().unwrap());
        let heard = std::thread::spawn(move || {
            let (mut line, _) = door.accept().unwrap();
            let (mut asked, mut some, mut end) = (Vec::new(), [0; 65536], usize::MAX);
            while asked.len() < end {
                let n = line.read(&mut some).unwrap_or(0);
                if n == 0 {
                    return asked;
                }
                asked.extend(&some[..n]);
                if end == usize::MAX
                    && let Some(at) = asked.windows(4).position(|w| w == b"\r\n\r\n")
                {
                    let head = String::from_utf8_lossy(&asked[..at]).to_lowercase();
                    end = at + 4 + head.split("content-length: ").nth(1).unwrap().lines().next().unwrap().parse::<usize>().unwrap();
                }
            }
            line.write_all(format!("HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}", answer.len()).as_bytes()).unwrap();
            asked
        });
        (url, heard)
    }

    #[test]
    fn a_file_goes_up_as_moodle_wants_it() {
        let dir = Folder::new("up");
        fs::create_dir_all(&dir.0).unwrap();
        let path = dir.0.join("x");
        let bytes: Vec<u8> = (0..700_000u32).map(|i| (i % 251) as u8).collect();
        fs::write(&path, &bytes).unwrap();
        let (url, heard) = serve(format!(r#"[{{"itemid":"55","filename":"Informe año.pdf","filesize":{},"filepath":"/a/"}}]"#, bytes.len()));
        let mut told = Vec::new();
        let fields = [("token", "secreto"), ("itemid", "0"), ("filepath", "/a/")];
        let up = send(&ureq::Agent::new_with_defaults(), &url, &fields, &path, "Informe \"año\".pdf", &AtomicBool::new(false), |n| told.push(n)).unwrap();
        assert_eq!(up, Uploaded { area: 55, name: "Informe año.pdf".into(), bytes: bytes.len() as u64 });
        assert!(told.iter().filter(|n| **n == bytes.len() as u64).count() >= 2, "told when the last byte leaves, not only when Moodle answers");
        let asked = heard.join().unwrap();
        let text = String::from_utf8_lossy(&asked);
        assert!(text.starts_with("POST /webservice/upload.php HTTP/1.1\r\n") && !text.to_lowercase().contains("transfer-encoding"), "{}", &text[..300]);
        assert!(text.contains("name=\"token\"\r\n\r\nsecreto\r\n") && text.contains("name=\"filepath\"\r\n\r\n/a/\r\n") && text.contains("filename=\"Informe año.pdf\"\r\n"));
        assert!(asked.windows(bytes.len()).any(|w| w == bytes), "every byte, in order");
    }

    #[test]
    fn it_can_be_stopped_and_a_cut_is_noticed() {
        let dir = Folder::new("stop");
        fs::create_dir_all(&dir.0).unwrap();
        let path = dir.0.join("x");
        fs::write(&path, vec![1; 9_000_000]).unwrap();
        let agent = ureq::Agent::new_with_defaults();
        let (url, heard) = serve("[]".into());
        let stop = AtomicBool::new(true);
        assert_eq!(send(&agent, &url, &[], &path, "x", &stop, |_| {}), Err(STOPPED.into()));
        assert!(heard.join().unwrap().len() < 9_000_000);

        let (url, _) = serve(r#"[{"itemid":5,"filename":"x","filesize":4}]"#.into());
        assert!(send(&agent, &url, &[], &path, "x", &AtomicBool::new(false), |_| {}).unwrap_err().contains("completo"));
        assert!(send(&agent, "http://127.0.0.1:1/", &[], &path, "x", &AtomicBool::new(false), |_| {}).unwrap_err().starts_with("No se pudo conectar"));
    }

    #[test]
    fn what_moodle_says_no_to() {
        for (status, text, says) in [
            (200, r#"{"error":"Token inválido","errorcode":"invalidtoken"}"#, "caducó"),
            (200, r#"[{"filename":"a","errortype":"fileoversized","error":"grande"}]"#, "tan grande"),
            (200, r#"[{"filename":"a","errortype":"filenameexist","error":"El archivo ya existe: a"}]"#, "ya existe"),
            (200, r#"{"error":"x","errorcode":"userquotalimit"}"#, "espacio"),
            (413, "<html>413 Request Entity Too Large</html>", "tan grande"),
            (502, "<html>Bad Gateway</html>", "respuesta 502"),
            (200, "[]", "inesperado"),
            (200, r#"[{"itemid":0,"filename":"a","filesize":1}]"#, "inesperado"),
        ] {
            let e = read_answer(status, text).unwrap_err();
            assert!(e.contains(says), "{says}: {e}");
        }
    }
}
