//! The folders where the student works: one for each assignment, inside the folder they chose
//! for the term. This module owns the disk: names, downloads, versions, PDFs, and a hidden
//! file in each folder that remembers what the app put there. Nothing of the student's is
//! deleted, moved or written over, and nothing is written outside the chosen folder.
//! What to prepare, and what the instructions say, comes from lib/folders.

use crate::convert;
use crate::files::{self, trouble};
use crate::net::{MOODLE, Paths};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

const MEMORY: &str = ".ace-taskboard.json";
const TEXT: &str = "INSTRUCTIONS.md";
const RESOURCES: &str = "Resources";
const PICTURES: &str = "Resources/Images";
const ORIGINALS: &str = "Originals";
pub const WORK: &str = "My Work";

pub const NO_ROOT: &str = "La carpeta del cuatrimestre no está.";
const NO_FOLDER: &str = "Esa carpeta ya no está donde estaba.";

/// How deep and how many folders are looked at to find where each assignment's is now.
const DEEPEST: usize = 4;
const MOST: usize = 4000;

/// Where the app keeps its own things on this computer.
pub struct Place {
    pub data: PathBuf,
    pub paths: Paths,
}

// ---------------------------------------------------------------- what is remembered

/// What the student chose, in the app's own folder.
#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct Setup {
    /// This program, so the organizer can ask it for the folders while the app is closed (scripts/sorter.ts).
    app: PathBuf,
    terms: BTreeMap<String, Term>,
}

#[derive(Serialize, Deserialize, Default, Clone)]
#[serde(default)]
struct Term {
    root: PathBuf,
    /// The page's own: which courses, which assignments, paused.
    options: Value,
    /// Where each assignment's folder was the last time, to notice when one is gone.
    made: BTreeMap<u64, String>,
}

/// What the app put in one assignment's folder. Hidden, in the folder itself, so it goes with it.
#[derive(Serialize, Deserialize, Default, Clone, PartialEq, Debug)]
#[serde(default)]
struct Memory {
    version: u32,
    site: String,
    course: u64,
    cmid: u64,
    title: String,
    /// When Moodle was asked about what is here. What was read before that changes nothing.
    read: u64,
    text: Option<Text>,
    files: Vec<Kept>,
    /// Earlier versions, set aside.
    old: Vec<String>,
}

impl Memory {
    /// The app opens with what it knew, and the organizer may have asked later.
    fn knows_more(&self, read: u64) -> bool {
        // One from the future is a clock that was put right.
        self.read > read && self.read <= now() + 10 * 60 * 1000
    }
}

#[derive(Serialize, Deserialize, Default, Clone, PartialEq, Debug)]
#[serde(default)]
struct Text {
    path: String,
    hash: String,
    /// The same key means the same text, without its date.
    key: String,
    /// The same, only for what the teacher wrote.
    asked: String,
    day: String,
    /// What was known then and the organizer can't know, like how much it is worth.
    facts: Value,
}

/// A file of Moodle's. `at` is the version Moodle has and `have` the one that is here.
#[derive(Serialize, Deserialize, Default, Clone, PartialEq, Debug)]
#[serde(default)]
struct Kept {
    url: String,
    name: String,
    at: Option<u64>,
    bytes: Option<u64>,
    /// Shown inside the text.
    picture: bool,
    day: String,
    /// Where it is, or where it will go.
    path: String,
    /// How it was left there. None until it arrives.
    stamp: Option<Stamp>,
    have: Option<u64>,
    have_day: String,
    pdf: Option<Pdf>,
    error: Option<String>,
    tries: u32,
    /// When it is tried again by itself.
    next: Option<u64>,
    /// Moodle doesn't show it any more. The one that is here stays.
    gone: bool,
}

#[derive(Serialize, Deserialize, Default, Clone, PartialEq, Debug)]
#[serde(default)]
struct Pdf {
    path: String,
    stamp: Option<Stamp>,
    /// The version it was made from, and its day.
    of: Option<u64>,
    day: String,
    /// The LibreOffice that made it.
    by: String,
}

/// Size and time of a file, to know later if somebody changed it.
type Stamp = [u64; 2];

fn stamp(file: &Path) -> Option<Stamp> {
    let about = fs::symlink_metadata(file).ok().filter(|m| m.is_file())?;
    Some([about.len(), about.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_nanos() as u64])
}

/// Nobody changed it since then.
fn left_as(dir: &Path, path: &str, was: Stamp) -> bool {
    inside(dir, path).is_ok_and(|p| stamp(&p) == Some(was))
}

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

impl Kept {
    /// What is left to do with it.
    fn step(&self, dir: &Path) -> &'static str {
        let there = |path: &str| inside(dir, path).is_ok_and(|p| p.is_file());
        if self.stamp.is_none() || self.have != self.at {
            return "fetch";
        }
        if !there(&self.path) {
            return "removed";
        }
        match &self.pdf {
            Some(p) if p.stamp.is_none() || p.of != self.have => "convert",
            Some(p) if !there(&p.path) => "removed",
            _ => "ready",
        }
    }
    fn went_well(&mut self) {
        (self.error, self.tries, self.next) = (None, 0, None);
    }
    /// Tried again after ten minutes and after an hour. Then it waits for the student.
    fn went_wrong(&mut self, error: String) {
        self.tries = if convert::is_final(&error) { 3 } else { self.tries + 1 };
        self.next = [10, 60].get(self.tries as usize - 1).map(|minutes| now() + minutes * 60_000);
        self.error = Some(error);
    }
}

// ---------------------------------------------------------------- what is told

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Look {
    /// As a person reads it. None while no folder was chosen for this term.
    root: Option<String>,
    /// It is there now. A disk that isn't plugged in is not an empty one.
    ready: bool,
    options: Value,
    /// The folders right inside it, to say which one is each subject's.
    dirs: Vec<String>,
    folders: Vec<Folder>,
    /// The LibreOffice that makes the PDFs, or how to install it.
    converter: Option<String>,
    install: Option<&'static str>,
    /// Another term has its folder.
    before: bool,
}

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    cmid: u64,
    course: u64,
    /// Inside the term's folder.
    path: String,
    /// false: it was there and now it isn't.
    here: bool,
    /// Folders the student already had that could be this one: they have to say.
    choices: Vec<String>,
    text: Option<TextView>,
    files: Vec<FileView>,
    /// Only when one folder is asked for.
    work: Option<Vec<Work>>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct TextView {
    path: String,
    key: String,
    asked: String,
    facts: Value,
    here: bool,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct FileView {
    url: String,
    name: String,
    at: Option<u64>,
    bytes: Option<u64>,
    picture: bool,
    /// Where it is. None until it arrives.
    path: Option<String>,
    pdf: Option<String>,
    /// "fetch", "convert", "ready" or "removed".
    step: &'static str,
    error: Option<String>,
    next: Option<u64>,
    gone: bool,
}

/// A file of the student's.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Work {
    pub path: String,
    pub bytes: u64,
    pub at: u64,
    /// One of the teacher's, that the student changed.
    edited: bool,
}

// ---------------------------------------------------------------- what is asked

/// The same questions come from the page and, with the app closed, from the organizer.
#[derive(Deserialize)]
#[serde(tag = "do", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Ask {
    Look { term: String },
    /// `picked`: the folder just chosen in the system's window becomes this term's.
    Set { term: String, options: Value, picked: bool },
    Open { term: String, job: Job },
    /// `inline`: the bytes, for a picture that was written inside the text itself.
    Fetch { term: String, cmid: u64, url: String, inline: Option<String> },
    Convert { term: String, cmid: u64, url: String },
    Write { term: String, cmid: u64, text: NewText },
    Folder { term: String, cmid: u64 },
}

#[derive(Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    cmid: u64,
    course: u64,
    title: String,
    /// The subject's folder: one that is there or the name of a new one.
    into: String,
    files: Vec<Wanted>,
    /// Another assignment of the subject has the same title.
    repeated: bool,
    /// One of `choices`, or "" for a new one.
    #[serde(default)]
    choice: Option<String>,
    /// Put back what the student took away, and try again what failed.
    #[serde(default)]
    again: bool,
    /// When Moodle was asked.
    #[serde(default)]
    read: u64,
}

#[derive(Deserialize, Clone, Default)]
pub struct Wanted {
    url: String,
    name: String,
    at: Option<u64>,
    bytes: Option<u64>,
    #[serde(default)]
    picture: bool,
    /// The day of this version, for its name when there are two.
    day: String,
}

#[derive(Deserialize, Default, Clone)]
pub struct NewText {
    text: String,
    key: String,
    asked: String,
    day: String,
    #[serde(default)]
    facts: Value,
    #[serde(default)]
    read: u64,
}

pub fn answer(place: &Place, ask: Ask) -> Result<Value, String> {
    fn told(what: impl Serialize) -> Result<Value, String> {
        serde_json::to_value(what).map_err(|e| e.to_string())
    }
    match ask {
        Ask::Look { term } => told(look(place, &term)),
        Ask::Set { term, options, picked } => told(set(place, &term, options, picked)?),
        Ask::Open { term, job } => told(open(place, &term, &job)?),
        Ask::Fetch { term, cmid, url, inline } => told(fetch(place, &term, cmid, &url, |k, part| match &inline {
            Some(bytes) => decode(bytes, part),
            None => files::bring(&place.paths, &k.url, &k.name, part, &STOP),
        })?),
        Ask::Convert { term, cmid, url } => {
            let office = convert::office().ok_or("Falta LibreOffice para hacer los PDF.")?;
            let rooms = place.data.join("converting");
            told(make_pdf(place, &term, cmid, &url, &office.version, |from, part| convert::to_pdf(&office, from, part, &rooms, &STOP))?)
        }
        Ask::Write { term, cmid, text } => told(write(place, &term, cmid, &text)?),
        Ask::Folder { term, cmid } => told(one(place, &term, cmid)?),
    }
}

static STOP: AtomicBool = AtomicBool::new(false);

/// Cuts the download or the conversion that is going on.
pub fn stop() {
    STOP.store(true, Ordering::Relaxed);
}

// ---------------------------------------------------------------- the student's choice

fn setup(place: &Place) -> Setup {
    fs::read(place.data.join("folders.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// One change at a time, also between the app and the organizer. Never for long: nothing is
/// downloaded or converted in here.
fn alone<T>(place: &Place, change: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    files::private_folder(&place.data)?;
    let door = fs::File::create(place.data.join("folders.lock")).map_err(trouble)?;
    door.lock().map_err(trouble)?;
    change()
}

fn save(to: &Path, what: &impl Serialize) -> Result<(), String> {
    let part = to.with_file_name(files::part_name());
    let bytes = serde_json::to_vec_pretty(what).map_err(|e| e.to_string())?;
    fresh(&part, &bytes).and_then(|()| fs::rename(&part, to)).map_err(|e| {
        let _ = fs::remove_file(&part);
        trouble(e)
    })
}

fn fresh(part: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut file = fs::File::create_new(part)?;
    file.write_all(bytes)?;
    file.sync_all()
}

/// Chosen in the system's window, and waiting for the student to say yes to the rest.
static PICKED: Mutex<Option<(String, PathBuf)>> = Mutex::new(None);

pub fn pick(place: &Place, term: &str, dir: &Path) -> Result<Look, String> {
    let dir = dir.canonicalize().map_err(|_| NO_ROOT)?;
    if dir.parent().is_none() || std::env::home_dir().is_some_and(|home| home.starts_with(&dir)) {
        return Err("Elige una carpeta solo para esto, por ejemplo «Universidad/Primer cuatrimestre».".into());
    }
    let part = dir.join(files::part_name());
    fresh(&part, b"").and_then(|()| fs::remove_file(&part)).map_err(trouble)?;
    let was = setup(place).terms.remove(term).unwrap_or_default();
    let look = look_at(&Term { root: dir.clone(), options: was.options, made: BTreeMap::new() }, false);
    *PICKED.lock().unwrap_or_else(|e| e.into_inner()) = Some((term.into(), dir));
    Ok(look)
}

/// Where the window to choose one starts: next to the last one.
pub fn near(place: &Place, term: &str) -> Option<PathBuf> {
    let mut setup = setup(place);
    let last = setup.terms.remove(term).or_else(|| setup.terms.pop_last().map(|(_, t)| t))?;
    last.root.parent().filter(|p| p.is_dir()).map(Path::to_path_buf)
}

fn set(place: &Place, term: &str, options: Value, picked: bool) -> Result<Look, String> {
    alone(place, || {
        let mut all = setup(place);
        let chosen = if picked { PICKED.lock().unwrap_or_else(|e| e.into_inner()).take_if(|(t, _)| t == term) } else { None };
        if let Some((_, root)) = chosen {
            let was = all.terms.entry(term.into()).or_default();
            // What was in the other one stays there. If the student moves it here, it is recognised.
            if was.root != root {
                *was = Term { root, ..Default::default() };
            }
        }
        let now = all.terms.get_mut(term).ok_or(NO_ROOT)?;
        now.options = options;
        all.app = std::env::current_exe().unwrap_or_default();
        save(&place.data.join("folders.json"), &all)
    })?;
    Ok(look(place, term))
}

/// After an update the program may be somewhere else.
pub fn remember_app(place: &Place) {
    let app = std::env::current_exe().unwrap_or_default();
    if place.data.join("folders.json").exists() && setup(place).app != app {
        let _ = alone(place, || {
            let mut all = setup(place);
            all.app = app;
            save(&place.data.join("folders.json"), &all)
        });
    }
}

/// The organizer only prepares folders while the app is closed: open, it does it itself.
/// Whoever holds this is the app (`shared`, many at once) or the organizer (alone).
pub fn turn(place: &Place, shared: bool) -> Option<fs::File> {
    files::private_folder(&place.data).ok()?;
    let door = fs::File::create(place.data.join("folders.turn")).ok()?;
    if shared { door.lock_shared().ok()? } else { door.try_lock().ok()? };
    Some(door)
}

// ---------------------------------------------------------------- finding them

/// A place that really is inside: no "..", and no links on the way.
fn inside(dir: &Path, path: &str) -> Result<PathBuf, String> {
    let mut at = dir.to_path_buf();
    for part in Path::new(path).components() {
        let Component::Normal(name) = part else { return Err("ruta no válida".into()) };
        at.push(name);
        if fs::symlink_metadata(&at).is_ok_and(|m| m.is_symlink()) {
            return Err(format!("«{}» es un enlace a otro lugar, así que no se usa.", name.to_string_lossy()));
        }
    }
    Ok(at)
}

fn room(dir: &Path, path: &str) -> Result<PathBuf, String> {
    let at = inside(dir, path)?;
    fs::create_dir_all(&at).map_err(trouble)?;
    Ok(at)
}

/// The folders right inside another one, without hidden ones or links.
fn children(dir: &Path) -> Vec<String> {
    let mut all: Vec<String> = fs::read_dir(dir).into_iter().flatten().flatten().filter(|e| e.file_type().is_ok_and(|t| t.is_dir())).filter_map(|e| e.file_name().into_string().ok()).filter(|n| !n.starts_with('.')).collect();
    all.sort();
    all
}

fn recall(dir: &Path) -> Option<Memory> {
    let at = inside(dir, MEMORY).ok()?;
    let memory: Memory = serde_json::from_slice(&fs::read(at).ok()?).ok()?;
    (memory.version == 1 && memory.site == MOODLE).then_some(memory)
}

/// Every assignment's folder, wherever the student moved it inside the term's.
fn scan(root: &Path) -> Vec<(PathBuf, Memory)> {
    let mut found = Vec::new();
    let mut next = vec![(root.to_path_buf(), 0)];
    let mut seen = 0;
    while let Some((dir, depth)) = next.pop() {
        if depth > 0 && let Some(memory) = recall(&dir) {
            found.push((dir, memory));
        } else if depth < DEEPEST {
            for name in children(&dir) {
                seen += 1;
                if seen <= MOST {
                    next.push((dir.join(name), depth + 1));
                }
            }
        }
    }
    found.sort_by(|a, b| a.0.cmp(&b.0));
    found
}

fn relative(root: &Path, at: &Path) -> String {
    at.strip_prefix(root).unwrap_or(at).to_string_lossy().into_owned()
}

fn find(term: &Term, cmid: u64) -> Option<(PathBuf, Memory)> {
    let is = |dir: PathBuf| recall(&dir).filter(|m| m.cmid == cmid).map(|m| (dir, m));
    let known = term.made.get(&cmid).and_then(|was| inside(&term.root, was).ok()).and_then(is);
    known.or_else(|| scan(&term.root).into_iter().find(|(_, m)| m.cmid == cmid))
}

fn term(place: &Place, name: &str) -> Result<Term, String> {
    setup(place).terms.remove(name).filter(|t| t.root.is_dir()).ok_or(NO_ROOT.into())
}

fn look(place: &Place, name: &str) -> Look {
    let mut setup = setup(place);
    let mine = setup.terms.remove(name);
    let before = !setup.terms.is_empty();
    mine.map_or_else(|| Look { root: None, ready: false, options: Value::Null, dirs: vec![], folders: vec![], converter: None, install: None, before }, |t| look_at(&t, before))
}

fn look_at(term: &Term, before: bool) -> Look {
    let ready = term.root.is_dir();
    let mut folders: Vec<Folder> = Vec::new();
    for (dir, memory) in if ready { scan(&term.root) } else { vec![] } {
        let path = relative(&term.root, &dir);
        // A copy the student made for themselves: the one that counts is the one from before.
        match folders.iter_mut().find(|f| f.cmid == memory.cmid) {
            Some(other) if term.made.get(&memory.cmid) == Some(&path) => *other = view(&term.root, &dir, &memory),
            Some(_) => {}
            None => folders.push(view(&term.root, &dir, &memory)),
        }
    }
    for (cmid, path) in &term.made {
        if !folders.iter().any(|f| f.cmid == *cmid) {
            folders.push(Folder { cmid: *cmid, path: path.clone(), ..Default::default() });
        }
    }
    let office = convert::office();
    Look {
        root: Some(as_read(&term.root)),
        ready,
        options: term.options.clone(),
        dirs: children(&term.root).into_iter().take(200).collect(),
        folders,
        install: if office.is_none() { convert::how_to_install() } else { None },
        converter: office.map(|o| o.version),
        before,
    }
}

/// "~/Universidad/2027" instead of the whole way.
fn as_read(path: &Path) -> String {
    let short = std::env::home_dir().and_then(|home| Some(Path::new("~").join(path.strip_prefix(home).ok()?)));
    short.as_deref().unwrap_or(path).to_string_lossy().into_owned()
}

fn view(root: &Path, dir: &Path, m: &Memory) -> Folder {
    Folder {
        cmid: m.cmid,
        course: m.course,
        path: relative(root, dir),
        here: true,
        choices: vec![],
        text: m.text.as_ref().map(|t| TextView { path: t.path.clone(), key: t.key.clone(), asked: t.asked.clone(), facts: t.facts.clone(), here: inside(dir, &t.path).is_ok_and(|p| p.is_file()) }),
        files: m
            .files
            .iter()
            .map(|k| FileView {
                url: k.url.clone(),
                name: k.name.clone(),
                at: k.at,
                bytes: k.bytes,
                picture: k.picture,
                path: k.stamp.map(|_| k.path.clone()),
                pdf: k.pdf.as_ref().filter(|p| p.stamp.is_some()).map(|p| p.path.clone()),
                step: k.step(dir),
                error: k.error.clone(),
                next: k.next,
                gone: k.gone,
            })
            .collect(),
        work: None,
    }
}

fn one(place: &Place, name: &str, cmid: u64) -> Result<Folder, String> {
    let term = term(place, name)?;
    Ok(match find(&term, cmid) {
        Some((dir, memory)) => Folder { work: Some(work(&dir, &memory)), ..view(&term.root, &dir, &memory) },
        None => Folder { cmid, path: term.made.get(&cmid).cloned().unwrap_or_default(), ..Default::default() },
    })
}

/// The term's folder, an assignment's or something in it. It has to be there.
pub fn locate(place: &Place, name: &str, cmid: Option<u64>, path: Option<&str>) -> Result<PathBuf, String> {
    let term = term(place, name)?;
    let Some(cmid) = cmid else { return Ok(term.root) };
    let (dir, _) = find(&term, cmid).ok_or(NO_FOLDER)?;
    let Some(path) = path else { return Ok(dir) };
    inside(&dir, path).and_then(|at| if at.exists() { Ok(at) } else { Err("Ese archivo ya no está en la carpeta.".into()) })
}

/// What the assignment's folder calls a file, when it is one of the student's there.
pub fn called(place: &Place, name: &str, cmid: u64, file: &Path) -> Option<String> {
    let (dir, m) = find(&term(place, name).ok()?, cmid)?;
    let path = relative(&dir.canonicalize().ok()?, &file.canonicalize().ok()?);
    work(&dir, &m).into_iter().map(|w| w.path).find(|p| *p == path)
}

/// Everything in the folder that the app didn't put there, and what the student changed of what it did.
fn work(dir: &Path, m: &Memory) -> Vec<Work> {
    const MOST: usize = 300;
    let texts = m.text.iter().map(|t| &t.path);
    let ours: HashSet<&String> = texts.chain(&m.old).chain(m.files.iter().filter_map(|k| k.pdf.as_ref()).map(|p| &p.path)).collect();
    let teacher = |path: &String| m.files.iter().find(|k| k.path == *path && k.stamp.is_some());
    let mut all = Vec::new();
    let mut next = vec![(dir.to_path_buf(), 0)];
    while let Some((at, depth)) = next.pop() {
        for entry in fs::read_dir(&at).into_iter().flatten().flatten() {
            let (Ok(kind), Ok(name)) = (entry.file_type(), entry.file_name().into_string()) else { continue };
            // Hidden, or half-written by another program.
            if name.starts_with(['.', '~']) || name.ends_with('~') || [".part", ".crdownload", ".tmp"].iter().any(|end| name.ends_with(end)) {
                continue;
            }
            let path = relative(dir, &entry.path());
            if kind.is_dir() && depth < DEEPEST {
                next.push((entry.path(), depth + 1));
            } else if kind.is_file() && !ours.contains(&path) && all.len() < MOST {
                let from = teacher(&path);
                let Some([bytes, at]) = stamp(&entry.path()) else { continue };
                if from.is_none_or(|k| k.stamp != Some([bytes, at])) {
                    all.push(Work { path, bytes, at: at / 1_000_000, edited: from.is_some() });
                }
            }
        }
    }
    let first = format!("{WORK}/");
    all.sort_by(|a, b| (!a.path.starts_with(&first), b.at, &a.path).cmp(&(!b.path.starts_with(&first), a.at, &b.path)));
    all
}

// ---------------------------------------------------------------- names

/// A title as the name of a folder: readable, and possible in any system.
fn folder_name(title: &str) -> String {
    let said = title.replace(": ", " - ").replace([':', '/', '\\', '|'], "-").replace(['*', '?', '"', '<', '>'], "");
    let said = said.split_whitespace().collect::<Vec<_>>().join(" ");
    let name = files::safe_name(&said[..said.floor_char_boundary(100)]);
    if said.is_empty() { "Tarea".into() } else { name }
}

/// What two names have in common for a person: no accents, capitals or signs.
fn plain(name: &str) -> String {
    let name = name.to_lowercase();
    let letters = name.chars().filter(|c| !('\u{300}'..='\u{36f}').contains(c)).map(|c| match c {
        'á' | 'à' | 'ä' | 'â' => 'a',
        'é' | 'è' | 'ë' | 'ê' => 'e',
        'í' | 'ì' | 'ï' | 'î' => 'i',
        'ó' | 'ò' | 'ö' | 'ô' => 'o',
        'ú' | 'ù' | 'ü' | 'û' => 'u',
        'ñ' => 'n',
        c if c.is_alphanumeric() => c,
        _ => ' ',
    });
    letters.collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ")
}

/// "Guía.pdf" → ("Guía", ".pdf")
fn split(name: &str) -> (&str, &str) {
    name.rfind('.').filter(|i| *i > 0).map_or((name, ""), |i| name.split_at(i))
}

fn dated(name: &str, day: &str) -> String {
    let (stem, end) = split(name);
    files::safe_name(&format!("{stem} ({day}){end}"))
}

/// Itself, or with a number if there is already something with that name.
fn names(name: &str, whole: bool) -> impl Iterator<Item = String> {
    let (stem, end) = if whole { (name, "") } else { split(name) };
    std::iter::once(name.to_string()).chain((2..1000).map(move |n| format!("{stem} ({n}){end}")))
}

fn taken(at: &Path) -> bool {
    fs::symlink_metadata(at).is_ok()
}

// ---------------------------------------------------------------- one folder

/// Makes the assignment's folder, or finds it, and notes what Moodle has for it.
fn open(place: &Place, name: &str, job: &Job) -> Result<Folder, String> {
    alone(place, || {
        let mut setup = setup(place);
        let term = setup.terms.get_mut(name).filter(|t| t.root.is_dir()).ok_or(NO_ROOT)?;
        let (dir, mut memory) = match find(term, job.cmid) {
            Some(found) => found,
            // It was there. Only the student knows why it isn't.
            None if term.made.contains_key(&job.cmid) && !job.again => return Ok(Folder { cmid: job.cmid, course: job.course, path: term.made[&job.cmid].clone(), ..Default::default() }),
            None => {
                let home = subject(&term.root, job)?;
                let same: Vec<String> = children(&home).into_iter().filter(|n| !plain(n).is_empty() && plain(n) == plain(&job.title) && !taken(&home.join(n).join(MEMORY))).collect();
                let dir = match (&job.choice, &same[..]) {
                    (None, [one]) if !job.repeated => home.join(one),
                    (Some(chosen), _) if same.contains(chosen) => home.join(chosen),
                    (None, []) => new_folder(&home, &job.title)?,
                    (Some(chosen), _) if chosen.is_empty() => new_folder(&home, &job.title)?,
                    _ => return Ok(Folder { cmid: job.cmid, course: job.course, choices: same, ..Default::default() }),
                };
                (dir, Memory { version: 1, site: MOODLE.into(), ..Default::default() })
            }
        };
        let before = memory.clone();
        let late = memory.knows_more(job.read);
        if !late {
            (memory.course, memory.cmid, memory.title) = (job.course, job.cmid, job.title.clone());
            note(&mut memory, job);
        }
        if job.again {
            retry(&dir, &mut memory);
        }
        if memory != before {
            memory.read = if late { memory.read } else { job.read };
            save(&dir.join(MEMORY), &memory)?;
        }
        for sub in [RESOURCES, ORIGINALS, WORK] {
            if before.cmid == 0 || job.again {
                room(&dir, sub)?;
            }
            sweep(&dir.join(sub));
        }
        sweep(&dir.join(PICTURES));
        let path = relative(&term.root, &dir);
        let root = term.root.clone();
        if term.made.get(&job.cmid) != Some(&path) {
            term.made.insert(job.cmid, path);
            save(&place.data.join("folders.json"), &setup)?;
        }
        Ok(view(&root, &dir, &memory))
    })
}

/// The subject's folder: where its other assignments are, even if the student moved or renamed it.
fn subject(root: &Path, job: &Job) -> Result<PathBuf, String> {
    let mut homes: BTreeMap<PathBuf, usize> = BTreeMap::new();
    for (dir, memory) in scan(root) {
        if memory.course == job.course && let Some(home) = dir.parent().filter(|p| *p != root) {
            *homes.entry(home.into()).or_default() += 1;
        }
    }
    if let Some((home, _)) = homes.into_iter().max_by_key(|(_, many)| *many) {
        return Ok(home);
    }
    let same: Vec<String> = children(root).into_iter().filter(|n| *n == job.into || plain(n) == plain(&job.into)).collect();
    match &same[..] {
        [one] => Ok(root.join(one)),
        many if many.contains(&job.into) => Ok(root.join(&job.into)),
        _ => room(root, &folder_name(&job.into)),
    }
}

fn new_folder(home: &Path, title: &str) -> Result<PathBuf, String> {
    for name in names(&folder_name(title), true) {
        match fs::create_dir(home.join(&name)) {
            Ok(()) => return Ok(home.join(name)),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => {}
            Err(e) => return Err(trouble(e)),
        }
    }
    Err("Hay demasiadas carpetas con ese nombre.".into())
}

/// Downloads that were cut short.
fn sweep(dir: &Path) {
    for entry in fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let old = entry.metadata().and_then(|m| m.modified()).is_ok_and(|at| at.elapsed().is_ok_and(|age| age > Duration::from_secs(60 * 60)));
        if old && name.starts_with(".ace-") && name.ends_with(".part") {
            let _ = fs::remove_file(entry.path());
        }
    }
}

/// Moodle's list, next to what is already here.
fn note(m: &mut Memory, job: &Job) {
    for k in &mut m.files {
        k.gone = !job.files.iter().any(|w| w.url == k.url);
    }
    // What never arrived and isn't there any more is only a name.
    m.files.retain(|k| !k.gone || k.stamp.is_some());
    // First the ones that keep their name, and then the PDFs that have to fit with them.
    let (alike, others): (Vec<&Wanted>, Vec<&Wanted>) = job.files.iter().partition(|w| !convert::converts(&w.name) || w.picture);
    for w in alike.into_iter().chain(others) {
        if !m.files.iter().any(|k| k.url == w.url) {
            let free = |folder: &str, name: String| {
                let used = |path: &String| m.files.iter().any(|k| k.path.eq_ignore_ascii_case(path) || k.pdf.as_ref().is_some_and(|p| p.path.eq_ignore_ascii_case(path)));
                names(&name, false).map(|n| format!("{folder}/{n}")).find(|path| !used(path)).unwrap_or_default()
            };
            let name = files::safe_name(&w.name);
            let office = convert::converts(&name) && !w.picture;
            let path = free(if w.picture { PICTURES } else if office { ORIGINALS } else { RESOURCES }, name.clone());
            let pdf = office.then(|| {
                let (stem, end) = split(&name);
                let plain = format!("{RESOURCES}/{stem}.pdf");
                // "Guía.docx" next to a "Guía.pdf" of the teacher's.
                let same = free(RESOURCES, format!("{stem}.pdf")) != plain;
                Pdf { path: free(RESOURCES, if same { format!("{stem} ({}).pdf", &end[1..]) } else { format!("{stem}.pdf") }), ..Default::default() }
            });
            m.files.push(Kept { url: w.url.clone(), path, pdf, ..Default::default() });
        }
        let Some(k) = m.files.iter_mut().find(|k| k.url == w.url) else { continue };
        (k.name, k.bytes, k.picture, k.day) = (w.name.clone(), w.bytes, w.picture, w.day.clone());
        if k.at != w.at {
            k.at = w.at;
            k.went_well();
        }
    }
}

/// The student asked for what isn't here, or for another try.
fn retry(dir: &Path, m: &mut Memory) {
    if m.text.as_ref().is_some_and(|t| !inside(dir, &t.path).is_ok_and(|p| p.is_file())) {
        m.text = None;
    }
    for k in &mut m.files {
        k.went_well();
        if k.step(dir) == "removed" && !k.gone {
            if !inside(dir, &k.path).is_ok_and(|p| p.is_file()) {
                k.stamp = None;
            } else if let Some(p) = &mut k.pdf {
                p.stamp = None;
            }
        }
    }
}

/// The folder and its memory, to change them. `STOP` starts clean for what comes.
fn ready(place: &Place, name: &str, cmid: u64) -> Result<(PathBuf, PathBuf, Memory), String> {
    let term = term(place, name)?;
    let (dir, memory) = find(&term, cmid).ok_or(NO_FOLDER)?;
    Ok((term.root, dir, memory))
}

/// Downloads one file. If it can't, the folder remembers why; trouble with Moodle itself or with the disk is told at once.
fn fetch(place: &Place, name: &str, cmid: u64, url: &str, get: impl FnOnce(&Kept, &Path) -> Result<(), String>) -> Result<Folder, String> {
    STOP.store(false, Ordering::Relaxed);
    let (root, dir, memory) = ready(place, name, cmid)?;
    let Some(k) = memory.files.iter().find(|k| k.url == url && k.step(&dir) == "fetch") else { return Ok(view(&root, &dir, &memory)) };
    let folder = room(&dir, Path::new(&k.path).parent().and_then(Path::to_str).unwrap_or(RESOURCES))?;
    let part = folder.join(files::part_name());
    let got = get(k, &part);
    change(place, name, cmid, url, got, files::is_general, |dir, k, old| {
        let was = k.stamp.map(|s| Was { path: &k.path, day: &k.have_day, untouched: left_as(dir, &k.path, s), worth: true });
        let (path, left) = settle(dir, &part, &k.path, &k.day, was, old)?;
        (k.path, k.stamp, k.have, k.have_day) = (path, Some(left), k.at, k.day.clone());
        Ok(())
    })
}

/// Turns one file into a PDF. The original stays.
fn make_pdf(place: &Place, name: &str, cmid: u64, url: &str, version: &str, make: impl FnOnce(&Path, &Path) -> Result<(), String>) -> Result<Folder, String> {
    STOP.store(false, Ordering::Relaxed);
    let (root, dir, memory) = ready(place, name, cmid)?;
    let Some(k) = memory.files.iter().find(|k| k.url == url && k.step(&dir) == "convert") else { return Ok(view(&root, &dir, &memory)) };
    let part = room(&dir, RESOURCES)?.join(files::part_name());
    let got = make(&inside(&dir, &k.path)?, &part);
    change(place, name, cmid, url, got, convert::is_general, |dir, k, old| {
        let (of, day) = (k.have, k.have_day.clone());
        let Some(p) = &mut k.pdf else { return Ok(()) };
        let was = p.stamp.map(|s| Was { path: &p.path, day: &p.day, untouched: left_as(dir, &p.path, s), worth: false });
        let (path, left) = settle(dir, &part, &p.path, &day, was, old)?;
        *p = Pdf { path, stamp: Some(left), of, day, by: format!("LibreOffice {version}") };
        Ok(())
    })
}

/// Notes how it went with one file, with the folder as it is now: it may have changed meanwhile.
fn change(place: &Place, name: &str, cmid: u64, url: &str, got: Result<(), String>, general: fn(&str) -> bool, put: impl FnOnce(&Path, &mut Kept, &mut Vec<String>) -> Result<(), String>) -> Result<Folder, String> {
    if let Err(e) = &got && general(e) {
        return Err(e.clone());
    }
    alone(place, || {
        let (root, dir, mut memory) = ready(place, name, cmid)?;
        let Memory { files, old, .. } = &mut memory;
        if let Some(k) = files.iter_mut().find(|k| k.url == url) {
            match got {
                Ok(()) => {
                    put(&dir, k, old)?;
                    k.went_well();
                }
                Err(e) => k.went_wrong(e),
            }
            save(&dir.join(MEMORY), &memory)?;
        }
        Ok(view(&root, &dir, &memory))
    })
}

/// The version that is there when a new one arrives.
struct Was<'a> {
    path: &'a str,
    day: &'a str,
    /// Nobody changed it since the app left it.
    untouched: bool,
    /// It is kept: it can't be made again from something else.
    worth: bool,
}

/// Gives a finished file its place. What the student changed stays as they left it and the new
/// one goes next to it with its date; what nobody touched is set aside with its own. Answers
/// where it is and how it was left.
fn settle(dir: &Path, part: &Path, path: &str, day: &str, was: Option<Was>, old: &mut Vec<String>) -> Result<(String, Stamp), String> {
    let done = (|| {
        let at = |path: &str| -> Result<(String, PathBuf), String> {
            let (folder, name) = path.rsplit_once('/').unwrap_or(("", path));
            Ok((name.to_string(), if folder.is_empty() { dir.to_path_buf() } else { room(dir, folder)? }))
        };
        let put = |folder: &Path, name: &str| -> Result<PathBuf, String> {
            for name in names(name, false) {
                let to = folder.join(name);
                // The same thing is already there: the student had it.
                if taken(&to) && same(part, &to) {
                    let _ = fs::remove_file(part);
                    return Ok(to);
                }
                match give(part, &to) {
                    Ok(()) => return Ok(to),
                    Err(e) if e.kind() == ErrorKind::AlreadyExists => {}
                    Err(e) => return Err(trouble(e)),
                }
            }
            Err("Hay demasiados archivos con ese nombre.".into())
        };
        let to = match was {
            Some(was) if inside(dir, was.path)?.is_file() => {
                let there = inside(dir, was.path)?;
                let (name, folder) = at(was.path)?;
                if same(part, &there) {
                    let _ = fs::remove_file(part);
                    there
                } else if !was.untouched {
                    put(&folder, &dated(&at(path)?.0, day))?
                } else if was.worth {
                    let aside = room(dir, ORIGINALS)?;
                    let away = names(&dated(&name, was.day), false).map(|n| aside.join(n)).find(|p| !taken(p)).ok_or("Hay demasiadas versiones de ese archivo.")?;
                    give(&there, &away).map_err(trouble)?;
                    old.push(relative(dir, &away));
                    put(&folder, &name)?
                } else {
                    fs::rename(part, &there).map_err(trouble)?;
                    there
                }
            }
            _ => {
                let (name, folder) = at(path)?;
                put(&folder, &name)?
            }
        };
        let left = stamp(&to).ok_or("El archivo no quedó en su lugar.")?;
        Ok((relative(dir, &to), left))
    })();
    if done.is_err() {
        let _ = fs::remove_file(part);
    }
    done
}

/// Moves a file to a name nobody uses. It fails before writing over anything.
fn give(from: &Path, to: &Path) -> std::io::Result<()> {
    match fs::hard_link(from, to) {
        Ok(()) => fs::remove_file(from),
        Err(e) if e.kind() == ErrorKind::AlreadyExists => Err(e),
        // Some disks know nothing about links.
        Err(_) if taken(to) => Err(ErrorKind::AlreadyExists.into()),
        Err(_) => fs::rename(from, to),
    }
}

fn same(a: &Path, b: &Path) -> bool {
    let size = |p: &Path| fs::symlink_metadata(p).ok().filter(|m| m.is_file()).map(|m| m.len());
    if size(a).is_none() || size(a) != size(b) {
        return false;
    }
    let (Ok(a), Ok(b)) = (fs::File::open(a), fs::File::open(b)) else { return false };
    let (mut a, mut b) = (std::io::BufReader::new(a).bytes(), std::io::BufReader::new(b).bytes());
    loop {
        match (a.next(), b.next()) {
            (None, None) => return true,
            (Some(Ok(x)), Some(Ok(y))) if x == y => {}
            _ => return false,
        }
    }
}

/// Always the same for the same bytes, in any computer and any version of the app (FNV-1a).
fn hash(bytes: &[u8]) -> String {
    format!("{:016x}", bytes.iter().fold(0xcbf2_9ce4_8422_2325_u64, |h, b| (h ^ u64::from(*b)).wrapping_mul(0x0100_0000_01b3)))
}

fn decode(base64: &str, part: &Path) -> Result<(), String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(base64).map_err(|_| convert::DAMAGED)?;
    fresh(part, &bytes).map_err(trouble)
}

/// Writes the instructions, if they say something new.
fn write(place: &Place, name: &str, cmid: u64, new: &NewText) -> Result<Folder, String> {
    alone(place, || {
        let (root, dir, mut memory) = ready(place, name, cmid)?;
        if memory.knows_more(new.read) || memory.text.as_ref().is_some_and(|t| t.key == new.key) {
            return Ok(view(&root, &dir, &memory));
        }
        let was = memory.text.take();
        let part = dir.join(files::part_name());
        fresh(&part, new.text.as_bytes()).map_err(trouble)?;
        let before = was.as_ref().map(|t| Was {
            path: &t.path,
            day: &t.day,
            // By what it says: opening it and saving it again changes nothing.
            untouched: inside(&dir, &t.path).and_then(|p| fs::read(p).map_err(trouble)).is_ok_and(|b| hash(&b) == t.hash),
            worth: t.asked != new.asked,
        });
        let (path, _) = settle(&dir, &part, TEXT, &new.day, before, &mut memory.old)?;
        let t = new.clone();
        memory.text = Some(Text { path, hash: hash(t.text.as_bytes()), key: t.key, asked: t.asked, day: t.day, facts: t.facts });
        memory.read = t.read;
        save(&dir.join(MEMORY), &memory)?;
        Ok(view(&root, &dir, &memory))
    })
}

#[cfg(test)]
#[path = "folders_test.rs"]
mod tests;
