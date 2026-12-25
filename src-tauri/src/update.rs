//! New versions, from this project's releases on GitHub. Each release carries update.json: what there
//! is to download, signed by whoever publishes (scripts/release.mjs). Nothing else gets installed,
//! not even if someone else managed to write in the repository.

use crate::files::{FULL, STOPPED, private_folder};
use aws_lc_rs::{digest, signature};
use base64::Engine;
use base64::prelude::BASE64_STANDARD;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

/// Releases on this computer to test with. As with the test Moodle (net.rs), it is decided when
/// the app is built, and scripts/build-apps.sh never builds one like that.
const SIM: Option<&str> = option_env!("ACE_UPDATE_SIM");
/// Only the apps of whoever publishes look for new versions (scripts/build-apps.sh). One that
/// someone builds for themselves, with their own board, would end up being the published one.
pub const RELEASES: Option<&str> = match (SIM, option_env!("ACE_UPDATES")) {
    (Some(local), _) => Some(local),
    (None, Some(_)) => Some("https://github.com/abrahandejesusaparicio-code/ace-taskboard-v2/releases"),
    (None, None) => None,
};
const _: () = assert!(match SIM { Some(local) => crate::net::starts(local, "http://127.0.0.1:"), None => true }, "the test releases have to be on this computer");

/// Half of the key that signs them. The other half only whoever publishes has.
pub const KEY: &str = match (SIM, option_env!("ACE_UPDATE_KEY")) {
    (Some(_), Some(test)) => test,
    _ => include_str!("../assets/update.pub"),
};

/// Which of a release's files is this device's.
const MINE: &str = if cfg!(target_os = "android") { "android" } else { "linux" };

static STOP: AtomicBool = AtomicBool::new(false);
pub fn stop() {
    STOP.store(true, Ordering::Relaxed);
}
/// Until someone says to stop, from now on.
pub fn going() -> &'static AtomicBool {
    STOP.store(false, Ordering::Relaxed);
    &STOP
}

const UNREACHED: &str = "No se pudo buscar una versión nueva. Revisa tu conexión.";
const NOWHERE: &str = "No se encontraron las versiones publicadas.";
const FORGED: &str = "Esa versión no lleva la firma de esta app, así que no se instala.";
const BROKEN: &str = "La versión nueva no llegó completa. Inténtalo otra vez.";

#[derive(Deserialize)]
struct Signed {
    /// The release, as text: exactly what was signed.
    signed: String,
    by: String,
}

#[derive(Deserialize, Clone)]
pub struct Release {
    pub version: String,
    /// What is new, in each language.
    news: BTreeMap<String, Vec<String>>,
    files: BTreeMap<String, Download>,
}

#[derive(Deserialize, Clone)]
struct Download {
    name: String,
    bytes: u64,
    sha256: String,
}

/// What the interface gets to know.
#[derive(Serialize)]
pub struct Newer {
    version: String,
    news: BTreeMap<String, Vec<String>>,
    bytes: u64,
}

impl Release {
    pub fn about(&self) -> Newer {
        Newer { version: self.version.clone(), news: self.news.clone(), bytes: self.files.get(MINE).map_or(0, |f| f.bytes) }
    }
}

/// 2.10.0 comes after 2.9.4. Only numbers: it is also part of an address.
fn order(version: &str) -> Option<[u32; 3]> {
    let parts: Vec<u32> = version.split('.').map(|n| n.parse().ok().filter(|_| n.bytes().all(|b| b.is_ascii_digit()))).collect::<Option<_>>()?;
    parts.try_into().ok()
}

fn get(url: &str) -> Result<ureq::http::Response<ureq::Body>, String> {
    use ureq::tls::{RootCerts, TlsConfig};
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .tls_config(TlsConfig::builder().root_certs(RootCerts::WebPki).build())
        .https_only(url.starts_with("https:"))
        .timeout_connect(Some(Duration::from_secs(20)))
        // It may be a slow connection, but never half a minute without anything arriving.
        .timeout_per_read(Some(Duration::from_secs(30)))
        .timeout_recv_response(Some(Duration::from_secs(30)))
        .http_status_as_error(false)
        .user_agent(concat!("ace-taskboard/", env!("CARGO_PKG_VERSION")))
        .build()
        .into();
    let answer = agent.get(url).call().map_err(|_| UNREACHED)?;
    match answer.status().as_u16() {
        200 => Ok(answer),
        404 => Err(NOWHERE.into()),
        _ => Err(UNREACHED.into()),
    }
}

/// The last release, if it comes after `mine` and has something for this device.
pub fn look(from: &str, key: &str, mine: &str) -> Result<Option<Release>, String> {
    let mut answer = get(&format!("{from}/latest/download/update.json"))?;
    let text = answer.body_mut().with_config().limit(256 * 1024).read_to_string().map_err(|_| UNREACHED)?;
    let release = check(&text, key)?;
    Ok((order(&release.version) > order(mine) && release.files.contains_key(MINE)).then_some(release))
}

/// What was signed, once it is known who signed it.
fn check(text: &str, key: &str) -> Result<Release, String> {
    // A Wi-Fi that wants its own page seen first also answers.
    let said: Signed = serde_json::from_str(text).map_err(|_| UNREACHED)?;
    let (Ok(key), Ok(by)) = (BASE64_STANDARD.decode(key.trim()), BASE64_STANDARD.decode(&said.by)) else { return Err(FORGED.into()) };
    signature::UnparsedPublicKey::new(&signature::ED25519, key).verify(said.signed.as_bytes(), &by).map_err(|_| FORGED)?;
    let release: Release = serde_json::from_str(&said.signed).map_err(|_| NOWHERE)?;
    let plain = |f: &Download| !f.name.is_empty() && f.name.bytes().all(|b| b.is_ascii_alphanumeric() || b"-._".contains(&b));
    if order(&release.version).is_none() || !release.files.values().all(plain) {
        return Err(NOWHERE.into());
    }
    Ok(release)
}

/// Downloads this device's file into `dir`, which is only for this. `told` hears how much has come.
/// It is there whole, or nothing is.
pub fn fetch(from: &str, release: &Release, dir: &Path, stop: &AtomicBool, told: impl FnMut(u64)) -> Result<PathBuf, String> {
    let file = release.files.get(MINE).ok_or(NOWHERE)?;
    clean(dir);
    private_folder(dir)?;
    let done = receive(&format!("{from}/download/v{}/{}", release.version, file.name), file, dir, stop, told);
    if done.is_err() {
        clean(dir);
    }
    done
}

fn receive(url: &str, file: &Download, dir: &Path, stop: &AtomicBool, mut told: impl FnMut(u64)) -> Result<PathBuf, String> {
    let room = |e: std::io::Error| if matches!(e.kind(), ErrorKind::StorageFull | ErrorKind::QuotaExceeded) { FULL.to_string() } else { format!("No se pudo guardar la versión nueva ({e}).") };
    let mut answer = get(url)?;
    let mut body = answer.body_mut().with_config().limit(file.bytes + 1).reader();
    let part = dir.join("part");
    let mut to = fs::File::create(&part).map_err(room)?;
    let (mut sum, mut came, mut some) = (digest::Context::new(&digest::SHA256), 0, vec![0; 64 * 1024]);
    loop {
        if stop.load(Ordering::Relaxed) {
            return Err(STOPPED.into());
        }
        let n = body.read(&mut some).map_err(|_| BROKEN)?;
        if n == 0 {
            break;
        }
        sum.update(&some[..n]);
        to.write_all(&some[..n]).map_err(room)?;
        came += n as u64;
        told(came);
    }
    to.sync_all().map_err(room)?;
    let sum: String = sum.finish().as_ref().iter().map(|b| format!("{b:02x}")).collect();
    if came != file.bytes || sum != file.sha256 {
        return Err(BROKEN.into());
    }
    let whole = dir.join(&file.name);
    fs::rename(&part, &whole).map_err(room)?;
    Ok(whole)
}

/// Nothing of it is kept once it is installed.
pub fn clean(dir: &Path) {
    let _ = fs::remove_dir_all(dir);
}

/// Puts the program that `zip` brings where this one is, which can go on running until it closes.
#[cfg(target_os = "linux")]
pub fn replace(zip: &Path, program: &Path, version: &str) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    let new = fs::read(zip).ok().and_then(|z| unzip(&z)).filter(|p| p.starts_with(b"\x7fELF")).ok_or(BROKEN)?;
    // Next to it, so that taking its place is a single step: there is always a whole program there.
    let beside = program.with_file_name(format!(".ace-taskboard-{version}"));
    let done = (|| {
        let _ = fs::remove_file(&beside);
        fs::write(&beside, new)?;
        fs::set_permissions(&beside, fs::Permissions::from_mode(0o755))?;
        fs::File::open(&beside)?.sync_all()
    })();
    let trouble = |e: std::io::Error| format!("No se pudo cambiar el programa en {} ({e}).", program.parent().unwrap_or(program).display());
    let done = done.map_err(trouble).and_then(|()| {
        // It has to open here, with this computer's libraries, before the one that works goes away.
        if opens(&beside).as_deref() != Some(version) {
            return Err("La versión nueva no abre en esta computadora, así que se queda la que tienes.".into());
        }
        fs::rename(&beside, program).map_err(trouble)
    });
    if done.is_err() {
        let _ = fs::remove_file(&beside);
    }
    done
}

/// The version that a program says it is.
#[cfg(target_os = "linux")]
fn opens(program: &Path) -> Option<String> {
    use std::process::{Command, Stdio};
    let mut tries = 0;
    let mut child = loop {
        match Command::new(program).arg("--version").stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn() {
            Ok(child) => break child,
            // Another program was being started just while this one was written.
            Err(e) if e.kind() == ErrorKind::ExecutableFileBusy && tries < 20 => tries += 1,
            Err(_) => return None,
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let until = std::time::Instant::now() + Duration::from_secs(20);
    while child.try_wait().ok()?.is_none() {
        if std::time::Instant::now() > until {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
        std::thread::sleep(Duration::from_millis(30));
    }
    let said = child.wait_with_output().ok()?;
    said.status.success().then(|| String::from_utf8_lossy(&said.stdout).trim().to_string())
}

/// The program inside the zip that people download, which has nothing else.
#[cfg(target_os = "linux")]
fn unzip(zip: &[u8]) -> Option<Vec<u8>> {
    let two = |i: usize| Some(u16::from_le_bytes(zip.get(i..i + 2)?.try_into().ok()?) as usize);
    let four = |i: usize| Some(u32::from_le_bytes(zip.get(i..i + 4)?.try_into().ok()?) as usize);
    // Its list of files is at the end, and says where each one starts.
    let end = (0..=zip.len().checked_sub(22)?).rev().take(66_000).find(|&i| four(i) == Some(0x0605_4b50))?;
    let entry = four(end + 16)?;
    if two(end + 10)? != 1 || four(entry)? != 0x0201_4b50 {
        return None;
    }
    let (how, packed, size, start) = (two(entry + 10)?, four(entry + 20)?, four(entry + 24)?, four(entry + 42)?);
    if four(start)? != 0x0403_4b50 {
        return None;
    }
    let from = start + 30 + two(start + 26)? + two(start + 28)?;
    let raw = zip.get(from..from.checked_add(packed)?)?;
    let program = match how {
        0 => raw.to_vec(),
        8 => miniz_oxide::inflate::decompress_to_vec_with_limit(raw, size).ok()?,
        _ => return None,
    };
    (program.len() == size).then_some(program)
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use aws_lc_rs::signature::{Ed25519KeyPair, KeyPair};
    use std::net::TcpListener;
    use std::os::unix::fs::PermissionsExt;

    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("ace-update-{name}-{}", std::process::id()));
            clean(&dir);
            fs::create_dir_all(&dir).unwrap();
            Folder(dir)
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            clean(&self.0);
        }
    }

    /// Somewhere to publish: what each address answers. As GitHub does, the last release is behind a redirect.
    fn publish(pages: Vec<(&'static str, Vec<u8>)>) -> String {
        let door = TcpListener::bind("127.0.0.1:0").unwrap();
        let home = format!("http://{}", door.local_addr().unwrap());
        std::thread::spawn(move || {
            for line in door.incoming() {
                let mut line = line.unwrap();
                let mut asked = String::new();
                let mut some = [0; 2048];
                while !asked.contains("\r\n\r\n") {
                    let n = line.read(&mut some).unwrap();
                    asked.push_str(&String::from_utf8_lossy(&some[..n]));
                }
                let path = asked.split(' ').nth(1).unwrap();
                let (head, body): (String, &[u8]) = match pages.iter().find(|(at, _)| *at == path) {
                    _ if path == "/latest/download/update.json" => ("302 Found\r\nlocation: /download/v2.3.0/update.json".into(), b""),
                    Some((_, body)) => ("200 OK".into(), body),
                    None => ("404 Not Found".into(), b"<!DOCTYPE html>"),
                };
                let _ = line.write_all(&[format!("HTTP/1.1 {head}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", body.len()).as_bytes(), body].concat());
            }
        });
        home
    }

    fn sum(of: &[u8]) -> String {
        digest::digest(&digest::SHA256, of).as_ref().iter().map(|b| format!("{b:02x}")).collect()
    }

    fn signed(by: &Ed25519KeyPair, release: &str) -> Vec<u8> {
        serde_json::json!({ "signed": release, "by": BASE64_STANDARD.encode(by.sign(release.as_bytes())) }).to_string().into_bytes()
    }

    fn release(version: &str, file: &[u8]) -> String {
        serde_json::json!({ "version": version, "news": { "es": ["Algo nuevo."], "en": ["Something new."] }, "files": { "linux": { "name": "Ace.zip", "bytes": file.len(), "sha256": sum(file) } } }).to_string()
    }

    fn keys() -> (Ed25519KeyPair, String) {
        let pair = Ed25519KeyPair::generate().unwrap();
        let public = BASE64_STANDARD.encode(pair.public_key());
        (pair, public)
    }

    /// The same way scripts/release.mjs packs it.
    fn zip(name: &str, program: &[u8]) -> Vec<u8> {
        let packed = miniz_oxide::deflate::compress_to_vec(program, 6);
        let common = [&20u16.to_le_bytes()[..], &[0; 2], &8u16.to_le_bytes(), &[0; 8], &(packed.len() as u32).to_le_bytes(), &(program.len() as u32).to_le_bytes(), &(name.len() as u16).to_le_bytes(), &[0; 2]].concat();
        let first = [b"PK\x03\x04", &common[..], name.as_bytes(), &packed].concat();
        let list = [b"PK\x01\x02", &20u16.to_le_bytes()[..], &common, &[0; 14], name.as_bytes()].concat();
        let end = [b"PK\x05\x06", &[0; 4][..], &1u16.to_le_bytes(), &1u16.to_le_bytes(), &(list.len() as u32).to_le_bytes(), &(first.len() as u32).to_le_bytes(), &[0; 2]].concat();
        [first, list, end].concat()
    }

    #[test]
    fn versions_go_by_number() {
        assert!(order("2.10.0") > order("2.9.4"));
        assert!(order("3.0.0") > order("2.99.99"));
        assert_eq!(order("2.1.0"), order("2.1.0"));
        for no in ["", "2.1", "2.1.0.0", "v2.1.0", "2.1.0-beta", "2.+1.0", "2.1.0/../..", "9999999999.0.0"] {
            assert!(order(no).is_none(), "{no}");
        }
    }

    #[test]
    fn only_a_later_version_is_offered() {
        let (pair, key) = keys();
        let home = publish(vec![("/download/v2.3.0/update.json", signed(&pair, &release("2.3.0", b"zip")))]);
        let found = look(&home, &key, "2.2.9").unwrap().unwrap().about();
        assert_eq!((found.version.as_str(), found.bytes, found.news["en"][0].as_str()), ("2.3.0", 3, "Something new."));
        assert!(look(&home, &key, "2.3.0").unwrap().is_none());
        assert!(look(&home, &key, "2.10.0").unwrap().is_none(), "an old release can't be passed off as new");
    }

    #[test]
    fn what_someone_else_signs_or_touches_is_not_installed() {
        let (pair, key) = keys();
        let (other, _) = keys();
        let good = signed(&pair, &release("2.3.0", b"zip"));
        let touched = String::from_utf8(good.clone()).unwrap().replace("Algo nuevo", "Algo peor").into_bytes();
        for bad in [signed(&other, &release("2.3.0", b"zip")), touched] {
            assert_eq!(look(&publish(vec![("/download/v2.3.0/update.json", bad)]), &key, "2.2.0").err().unwrap(), FORGED);
        }
        // Even well signed, a name can only be a name.
        let away = release("2.3.0", b"zip").replace("Ace.zip", "../../Ace.zip");
        assert_eq!(look(&publish(vec![("/download/v2.3.0/update.json", signed(&pair, &away))]), &key, "2.2.0").err().unwrap(), NOWHERE);
        // A Wi-Fi with its own page, a private repository and no connection.
        assert_eq!(look(&publish(vec![("/download/v2.3.0/update.json", b"<html>Acepta</html>".to_vec())]), &key, "2.2.0").err().unwrap(), UNREACHED);
        assert_eq!(look(&publish(vec![]), &key, "2.2.0").err().unwrap(), NOWHERE);
        assert_eq!(look("http://127.0.0.1:9", &key, "2.2.0").err().unwrap(), UNREACHED);
    }

    #[test]
    fn the_real_key_is_a_key() {
        assert_eq!(BASE64_STANDARD.decode(include_str!("../assets/update.pub").trim()).unwrap().len(), 32);
    }

    #[test]
    fn a_download_comes_whole_or_not_at_all() {
        let dir = Folder::new("fetch");
        let file: Vec<u8> = (0..300_000u32).map(|i| (i * 7) as u8).collect();
        let said: Release = serde_json::from_str(&release("2.3.0", &file)).unwrap();
        let home = publish(vec![("/download/v2.3.0/Ace.zip", file.clone())]);
        let mut parts = vec![];
        let got = fetch(&home, &said, &dir.0, &AtomicBool::new(false), |n| parts.push(n)).unwrap();
        assert_eq!((fs::read(&got).unwrap() == file, parts.last()), (true, Some(&300_000)));
        assert!(parts.windows(2).all(|w| w[0] < w[1]));
        // Another file with the same size, a cut one and a longer one.
        let mut other = file.clone();
        other[1000] ^= 1;
        for bad in [other, file[..200_000].to_vec(), [&file[..], b"more"].concat()] {
            let home = publish(vec![("/download/v2.3.0/Ace.zip", bad)]);
            assert_eq!(fetch(&home, &said, &dir.0, &AtomicBool::new(false), |_| {}).unwrap_err(), BROKEN);
            assert!(fs::read_dir(&dir.0).map_or(true, |mut d| d.next().is_none()), "nothing is left");
        }
        assert_eq!(fetch(&home, &said, &dir.0, &AtomicBool::new(true), |_| {}).unwrap_err(), STOPPED);
    }

    /// A program that says a version, for `opens`. It is not a script: only real programs are taken.
    fn program(says: &str) -> Vec<u8> {
        let dir = Folder::new(&format!("cc-{says}-{:?}", std::thread::current().id()).replace(['(', ')'], ""));
        let (code, out) = (dir.0.join("a.rs"), dir.0.join("a"));
        fs::write(&code, format!("fn main() {{ if std::env::args().nth(1).as_deref() == Some(\"--version\") {{ println!({says:?}) }} }}")).unwrap();
        assert!(std::process::Command::new("rustc").args(["-C", "opt-level=0", "-o"]).arg(&out).arg(&code).status().unwrap().success());
        fs::read(&out).unwrap()
    }

    #[test]
    fn the_new_program_takes_the_place_only_if_it_opens() {
        let dir = Folder::new("replace");
        let (at, box_) = (dir.0.join("ace-taskboard-v2"), dir.0.join("new.zip"));
        fs::write(&at, "the one that works").unwrap();
        let good = program("2.3.0");
        // Something that isn't a program, one that doesn't open here and one that is another version.
        for (bad, version) in [(zip("ace", b"#!/bin/sh\necho 2.3.0\n"), "2.3.0"), (zip("ace", b"\x7fELF, but not really"), "2.3.0"), (zip("ace", &good), "2.4.0"), (zip("ace", &good)[..2000].to_vec(), "2.3.0")] {
            fs::write(&box_, bad).unwrap();
            assert!(replace(&box_, &at, version).is_err());
            assert_eq!(fs::read(&at).unwrap(), b"the one that works");
        }
        fs::write(&box_, zip("ace", &good)).unwrap();
        replace(&box_, &at, "2.3.0").unwrap();
        assert!(fs::read(&at).unwrap() == good);
        assert_eq!(fs::metadata(&at).unwrap().permissions().mode() & 0o777, 0o755);
        assert_eq!(fs::read_dir(&dir.0).unwrap().count(), 2, "and nothing else is left there");
        // A folder where it can't write: it says where.
        let shut = dir.0.join("shut");
        fs::create_dir(&shut).unwrap();
        fs::write(shut.join("ace"), "x").unwrap();
        fs::set_permissions(&shut, fs::Permissions::from_mode(0o555)).unwrap();
        let said = replace(&box_, &shut.join("ace"), "2.3.0").unwrap_err();
        fs::set_permissions(&shut, fs::Permissions::from_mode(0o755)).unwrap();
        assert!(said.contains("shut") && said.starts_with("No se pudo cambiar"), "{said}");
    }

    #[test]
    fn a_zip_made_by_others_is_read_too() {
        let dir = Folder::new("zip");
        fs::write(dir.0.join("ace-taskboard-v2"), b"\x7fELF a program ".repeat(5000)).unwrap();
        let done = std::process::Command::new("python3").args(["-m", "zipfile", "-c", "a.zip", "ace-taskboard-v2"]).current_dir(&dir.0).status().unwrap();
        assert!(done.success());
        assert!(unzip(&fs::read(dir.0.join("a.zip")).unwrap()).unwrap() == b"\x7fELF a program ".repeat(5000));
        for no in [&b""[..], b"PK\x05\x06", &[0; 40]] {
            assert!(unzip(no).is_none());
        }
    }
}
