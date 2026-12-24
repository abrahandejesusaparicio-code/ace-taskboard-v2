//! A teacher's Word, PowerPoint or Excel file as a PDF, made by the LibreOffice of this
//! computer without showing it. The file comes from somebody else, so it is opened apart:
//! without network, without seeing anything of the student's, with macros off and for a
//! limited time. The original is only copied.

use crate::files::{self, FULL, STOPPED, trouble};
use std::ffi::OsString;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant, SystemTime};

pub const PASSWORD: &str = "Tiene contraseña, así que no se puede convertir.";
pub const DAMAGED: &str = "El archivo está dañado o no es lo que dice su nombre.";
const SLOW: &str = "Tardó demasiado en convertirse.";
const FAILED: &str = "LibreOffice no pudo convertirlo.";

/// What it turns into a PDF. The rest stays as it is.
const KINDS: &[&str] = &["docx", "doc", "odt", "rtf", "pptx", "ppt", "ppsx", "pps", "odp", "xlsx", "xls", "ods"];
const SHEETS: &[&str] = &["xlsx", "xls", "ods"];
const LONGEST: Duration = Duration::from_secs(150);

fn extension(name: &str) -> String {
    Path::new(name).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

pub fn converts(name: &str) -> bool {
    KINDS.contains(&extension(name).as_str())
}

/// LibreOffice, as it is installed here.
#[derive(Debug, Clone)]
pub struct Office {
    program: PathBuf,
    /// Its own folder, when it isn't one of the system's.
    home: Option<PathBuf>,
    pub version: String,
}

/// null while it isn't installed. It is looked for every time, so it is noticed as soon as it is.
pub fn office() -> Option<Office> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    let usual = ["/usr/bin", "/usr/local/bin"].map(PathBuf::from);
    let own = fs::read_dir("/opt").into_iter().flatten().flatten().filter(|e| e.file_name().to_string_lossy().starts_with("libreoffice")).map(|e| e.path().join("program"));
    std::env::split_paths(&path).chain(usual).chain(own).flat_map(|dir| ["soffice", "libreoffice"].map(|name| dir.join(name))).find_map(|p| at(&p))
}

fn at(program: &Path) -> Option<Office> {
    static KNOWN: std::sync::Mutex<Option<(PathBuf, SystemTime, String)>> = std::sync::Mutex::new(None);
    let program = program.canonicalize().ok().filter(|p| p.is_file())?;
    let home = program.parent().filter(|p| p.ends_with("program")).and_then(Path::parent).map(Path::to_path_buf);
    let since = fs::metadata(&program).and_then(|m| m.modified()).ok()?;
    let mut known = KNOWN.lock().unwrap_or_else(|e| e.into_inner());
    let version = match &*known {
        Some((p, at, version)) if *p == program && *at == since => version.clone(),
        _ => {
            let said = Command::new(&program).arg("--version").stdin(Stdio::null()).stderr(Stdio::null()).output().ok()?;
            let said = String::from_utf8_lossy(&said.stdout);
            let version = said.split_whitespace().find(|w| w.starts_with(|c: char| c.is_ascii_digit())).unwrap_or("").to_string();
            *known = Some((program.clone(), since, version.clone()));
            version
        }
    };
    Some(Office { program, home, version })
}

/// How to install it, on the systems where that is one line.
pub fn how_to_install() -> Option<&'static str> {
    [("/usr/bin/pacman", "sudo pacman -S libreoffice-fresh"), ("/usr/bin/apt", "sudo apt install libreoffice"), ("/usr/bin/dnf", "sudo dnf install libreoffice")]
        .into_iter()
        .find(|(tool, _)| Path::new(tool).exists())
        .map(|(_, line)| line)
}

/// A folder only for one conversion, gone when it ends.
struct Room(PathBuf);
impl Drop for Room {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

/// Leaves the PDF of `original` as `part`. `rooms` is a folder of the app's to work in.
pub fn to_pdf(office: &Office, original: &Path, part: &Path, rooms: &Path, stop: &AtomicBool) -> Result<(), String> {
    clean(rooms);
    let room = Room(rooms.join(files::part_name()));
    files::private_folder(&room.0)?;
    // Always the same name: the teacher's is never part of a command.
    let end = extension(&original.to_string_lossy());
    let document = format!("document.{end}");
    fs::copy(original, room.0.join(&document)).map_err(trouble)?;
    if let Some(no) = unusable(&room.0.join(&document), &end) {
        return Err(no.into());
    }
    let profile = room.0.join("profile/user");
    fs::create_dir_all(&profile).and_then(|()| fs::create_dir_all(room.0.join("home"))).and_then(|()| fs::write(profile.join("registrymodifications.xcu"), SETTINGS)).map_err(trouble)?;
    let mut run = command(way(), office, &room.0, &document, SHEETS.contains(&end.as_str()));
    wait(&mut run, LONGEST, stop)?;
    let made = room.0.join("out/document.pdf");
    if !is_pdf(&made) {
        return Err(FAILED.into());
    }
    fs::copy(&made, part).map(|_| ()).map_err(|e| {
        let _ = fs::remove_file(part);
        trouble(e)
    })
}

/// What a conversion that was cut short left behind.
fn clean(rooms: &Path) {
    for entry in fs::read_dir(rooms).into_iter().flatten().flatten() {
        let old = entry.metadata().and_then(|m| m.modified()).is_ok_and(|at| at.elapsed().is_ok_and(|age| age > Duration::from_secs(60 * 60)));
        if old && entry.file_name().to_string_lossy().starts_with(".ace-") {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

/// Seen in the file itself, before opening it.
fn unusable(file: &Path, end: &str) -> Option<&'static str> {
    const ZIP: &[u8] = b"PK\x03\x04";
    const OLE: &[u8] = &[0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    let bytes = fs::read(file).ok()?;
    if bytes.is_empty() {
        return Some(DAMAGED);
    }
    let modern = end.ends_with('x') || end.starts_with("od");
    if modern && bytes.starts_with(OLE) {
        // Office keeps a protected document inside a file of the old kind.
        let mark: Vec<u8> = "EncryptedPackage".encode_utf16().flat_map(u16::to_le_bytes).collect();
        return bytes.windows(mark.len()).any(|w| w == mark).then_some(PASSWORD);
    }
    (modern && !bytes.starts_with(ZIP)).then_some(DAMAGED)
}

/// The names come from LibreOffice's own schema (share/registry/main.xcd).
const SETTINGS: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableActiveContent" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisablePythonRuntime" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Misc"><prop oor:name="FirstRun" oor:op="fuse"><value>false</value></prop></item>
</oor:items>
"#;

/// How far it can be kept from the rest of the computer.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Way {
    /// It sees only the system's programs and the folder of this conversion.
    Apart,
    /// It only loses the network.
    Offline,
    Plain,
}

fn way() -> Way {
    static WAY: OnceLock<Way> = OnceLock::new();
    let works = |mut c: Command| c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status().is_ok_and(|s| s.success());
    *WAY.get_or_init(|| {
        let mut apart = Command::new("bwrap");
        apart.args(system()).arg("true");
        let mut offline = Command::new("unshare");
        offline.args(["-rn", "true"]);
        if works(apart) {
            Way::Apart
        } else if works(offline) {
            Way::Offline
        } else {
            Way::Plain
        }
    })
}

/// The system's programs, to be read, and nothing of the student's.
fn system() -> Vec<OsString> {
    let mut all: Vec<OsString> = ["--unshare-all", "--die-with-parent", "--new-session", "--ro-bind", "/usr", "/usr", "--proc", "/proc", "--dev", "/dev", "--tmpfs", "/tmp"].map(Into::into).into();
    for dir in ["/bin", "/sbin", "/lib", "/lib64", "/lib32"] {
        match fs::read_link(dir) {
            Ok(to) => all.extend(["--symlink".into(), to.into(), dir.into()]),
            Err(_) => all.extend(["--ro-bind-try", dir, dir].map(Into::into)),
        }
    }
    for some in ["/etc/fonts", "/etc/libreoffice", "/etc/ld.so.cache", "/etc/alternatives", "/etc/localtime", "/etc/passwd", "/var/cache/fontconfig"] {
        all.extend(["--ro-bind-try", some, some].map(Into::into));
    }
    all
}

fn command(way: Way, office: &Office, room: &Path, document: &str, sheet: bool) -> Command {
    let inside = if way == Way::Apart { Path::new("/work") } else { room };
    // It can't fill the memory or the disk, and it gives way to whatever the student is doing.
    let limits = ["--as=8589934592", "--fsize=1073741824", "--core=0", "nice", "-n", "15"];
    let mut run = if way == Way::Plain { Command::new("nice") } else { Command::new("prlimit") };
    if way == Way::Plain { run.args(["-n", "15"]) } else { run.args(limits) };
    match way {
        Way::Apart => {
            run.arg("bwrap").args(system());
            if let Some(home) = &office.home {
                run.arg("--ro-bind").arg(home).arg(home);
            }
            run.arg("--bind").arg(room).arg(inside);
            // The student's fonts: a document may have been written with them.
            if let Some(home) = std::env::home_dir() {
                for fonts in [".local/share/fonts", ".fonts"] {
                    run.arg("--ro-bind-try").arg(home.join(fonts)).arg(inside.join("home").join(fonts));
                }
            }
            run.arg("--chdir").arg(inside);
        }
        Way::Offline => {
            run.args(["unshare", "-rn"]);
        }
        Way::Plain => {}
    }
    let url = tauri::Url::from_directory_path(inside.join("profile")).map(String::from).unwrap_or_default();
    // A sheet that doesn't fit on a page is cut in pieces: each one goes whole on its own page.
    let kind = if sheet { r#"pdf:calc_pdf_Export:{"SinglePageSheets":{"type":"boolean","value":"true"}}"# } else { "pdf" };
    run.arg(&office.program)
        .arg(format!("-env:UserInstallation={}", url.trim_end_matches('/')))
        .args(["--headless", "--norestore", "--nolockcheck", "--nodefault", "--nofirststartwizard", "--nologo", "--convert-to", kind, "--outdir"])
        .arg(inside.join("out"))
        .arg(inside.join(document));
    // Nothing of the session either: only how this computer writes dates and numbers.
    run.env_clear().env("PATH", "/usr/bin:/bin").env("HOME", inside.join("home")).env("SAL_USE_VCLPLUGIN", "svp");
    run.envs(std::env::vars_os().filter(|(k, _)| k.to_str().is_some_and(|k| k == "LANG" || k.starts_with("LC_"))));
    run.current_dir(room).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    run
}

/// Until it ends by itself, takes too long or someone says to stop. It never leaves anything running.
fn wait(run: &mut Command, longest: Duration, stop: &AtomicBool) -> Result<(), String> {
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(run, 0);
    let mut child = run.spawn().map_err(|e| format!("{FAILED} ({e})"))?;
    let until = Instant::now() + longest;
    loop {
        match child.try_wait() {
            Ok(Some(_)) => return Ok(()),
            Ok(None) if stop.load(Ordering::Relaxed) || Instant::now() > until => {
                // It starts others: all of them.
                let _ = Command::new("kill").args(["-KILL", "--", &format!("-{}", child.id())]).status();
                let _ = child.kill();
                let _ = child.wait();
                return Err(if stop.load(Ordering::Relaxed) { STOPPED } else { SLOW }.into());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(60)),
            Err(e) => return Err(trouble(e)),
        }
    }
}

/// Whole and with at least one page.
fn is_pdf(file: &Path) -> bool {
    let mut bytes = Vec::new();
    if fs::File::open(file).and_then(|mut f| f.read_to_end(&mut bytes)).is_err() {
        return false;
    }
    let has = |what: &[u8], where_: &[u8]| where_.windows(what.len()).any(|w| w == what);
    let end = &bytes[bytes.len().saturating_sub(1024)..];
    // The pages can be written packed.
    bytes.starts_with(b"%PDF-") && has(b"%%EOF", end) && (has(b"/Type/Page", &bytes) || has(b"/Type /Page", &bytes) || has(b"/ObjStm", &bytes))
}

/// Trouble of this computer and not of the document.
pub fn is_general(error: &str) -> bool {
    [FULL, STOPPED].contains(&error)
}

/// Trying again would end the same.
pub fn is_final(error: &str) -> bool {
    [PASSWORD, DAMAGED].contains(&error)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("ace-convert-{name}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            Folder(dir)
        }
        /// A stand-in for LibreOffice that does what the lines say. $1 is where the PDF goes.
        fn office(&self, lines: &str) -> Office {
            let program = self.0.join("office/program/soffice");
            fs::create_dir_all(program.parent().unwrap()).unwrap();
            fs::write(&program, format!("#!/bin/sh\nfor a; do case \"$o\" in --outdir) set -- \"$a\";; esac; o=$a; done\n{lines}\n")).unwrap();
            #[cfg(unix)]
            fs::set_permissions(&program, std::os::unix::fs::PermissionsExt::from_mode(0o755)).unwrap();
            Office { program, home: Some(self.0.join("office")), version: "1".into() }
        }
        fn document(&self, name: &str, bytes: &[u8]) -> PathBuf {
            let at = self.0.join(name);
            fs::write(&at, bytes).unwrap();
            at
        }
        fn convert(&self, office: &Office, name: &str, stop: &AtomicBool) -> Result<Vec<u8>, String> {
            let part = self.0.join("part");
            let _ = fs::remove_file(&part);
            to_pdf(office, &self.0.join(name), &part, &self.0.join("rooms"), stop)?;
            Ok(fs::read(&part).unwrap())
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
    const GOOD: &str = "mkdir -p \"$1\"; printf '%%PDF-1.7 /Type/Page %%%%EOF' > \"$1/document.pdf\"";

    #[test]
    fn it_keeps_the_original_and_only_what_is_a_pdf() {
        let f = Folder::new("good");
        let going = AtomicBool::new(false);
        let doc = f.document("Guía; rm -rf $(x).docx", b"PK\x03\x04hola");
        assert_eq!(f.convert(&f.office(GOOD), "Guía; rm -rf $(x).docx", &going).unwrap(), b"%PDF-1.7 /Type/Page %%EOF");
        assert_eq!(fs::read(doc).unwrap(), b"PK\x03\x04hola");
        for (bad, why) in [("true", "nothing made"), ("mkdir -p \"$1\"; echo hola > \"$1/document.pdf\"", "not a PDF"), ("mkdir -p \"$1\"; printf '%%PDF-1.7 /Type/Page' > \"$1/document.pdf\"", "cut")] {
            assert_eq!(f.convert(&f.office(bad), "Guía; rm -rf $(x).docx", &going), Err(FAILED.into()), "{why}");
        }
        assert_eq!(fs::read_dir(f.0.join("rooms")).unwrap().count(), 0, "nothing is left behind");
    }

    #[test]
    fn it_sees_nothing_of_the_student() {
        if way() != Way::Apart {
            return;
        }
        let f = Folder::new("apart");
        f.document("a.docx", b"PK\x03\x04");
        let secret = f.document("secreto.txt", b"x");
        let look = format!("[ -e '{}' ] && exit; [ -e '{}/.config' ] && exit; [ -n \"$DISPLAY$WAYLAND_DISPLAY$DBUS_SESSION_BUS_ADDRESS\" ] && exit; [ \"$(ls /sys/class/net 2>/dev/null | grep -v '^lo$')\" ] && exit; {GOOD}", secret.display(), std::env::home_dir().unwrap().display());
        assert!(f.convert(&f.office(&look), "a.docx", &AtomicBool::new(false)).is_ok());
    }

    #[test]
    fn it_stops_and_leaves_nothing_running() {
        let f = Folder::new("stop");
        f.document("a.docx", b"PK\x03\x04");
        let office = f.office("sleep 987.5 & sleep 987.5");
        let stop = AtomicBool::new(false);
        let began = Instant::now();
        std::thread::scope(|s| {
            s.spawn(|| {
                std::thread::sleep(Duration::from_millis(500));
                stop.store(true, Ordering::Relaxed);
            });
            assert_eq!(f.convert(&office, "a.docx", &stop), Err(STOPPED.into()));
        });
        assert!(began.elapsed() < Duration::from_secs(5));
        let going = AtomicBool::new(false);
        let mut slow = command(way(), &office, &f.0, "a.docx", false);
        assert_eq!(wait(&mut slow, Duration::from_millis(400), &going), Err(SLOW.into()));
        std::thread::sleep(Duration::from_millis(200));
        let left = Command::new("pgrep").args(["-f", "^sleep 987.5"]).output().unwrap();
        assert!(left.stdout.is_empty(), "{}", String::from_utf8_lossy(&left.stdout));
    }

    /// With real documents and the real LibreOffice, by hand:
    /// ACE_DOCUMENTS=folder cargo test --release real_documents -- --ignored --nocapture
    #[test]
    #[ignore]
    fn real_documents() {
        let from = PathBuf::from(std::env::var_os("ACE_DOCUMENTS").expect("ACE_DOCUMENTS"));
        let office = office().expect("LibreOffice");
        println!("LibreOffice {}, {:?}", office.version, way());
        let f = Folder::new("real");
        let mut all: Vec<PathBuf> = fs::read_dir(&from).unwrap().flatten().map(|e| e.path()).filter(|p| converts(&p.to_string_lossy())).collect();
        all.sort();
        for doc in all {
            let (began, to) = (Instant::now(), doc.with_extension(format!("{}.pdf", extension(&doc.to_string_lossy()))));
            let _ = fs::remove_file(&to);
            let how = to_pdf(&office, &doc, &to, &f.0.join("rooms"), &AtomicBool::new(false));
            println!("{:>6} ms  {}  {how:?}", began.elapsed().as_millis(), doc.file_name().unwrap().to_string_lossy());
        }
    }

    #[test]
    fn what_cant_be_converted_is_known_before_opening_it() {
        let f = Folder::new("look");
        let ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
        let locked: Vec<u8> = ole.iter().copied().chain("..EncryptedPackage".encode_utf16().flat_map(u16::to_le_bytes)).collect();
        for (name, bytes, says) in [
            ("a.docx", &b"PK\x03\x04"[..], None),
            ("a.docx", &locked, Some(PASSWORD)),
            // An old file with the new name: LibreOffice opens it.
            ("a.docx", &ole, None),
            ("a.pptx", b"hola", Some(DAMAGED)),
            ("a.odt", b"", Some(DAMAGED)),
            ("a.doc", &ole, None),
            ("a.xls", b"<table>", None),
        ] {
            let at = f.document(name, bytes);
            assert_eq!(unusable(&at, &extension(name)), says, "{name} {bytes:?}");
        }
        assert!(converts("Guía.DOCX") && converts("a.ppt") && !converts("a.pdf") && !converts("docx") && !converts("a.docm"));
    }
}
