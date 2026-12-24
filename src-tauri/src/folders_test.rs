use super::*;

const DOOR: &str = "https://moodle.ulatina.edu.pa/webservice/pluginfile.php/1/";

/// Only one window to choose a folder is open at a time in the app, but tests run together.
static CHOOSING: Mutex<()> = Mutex::new(());

/// A computer of its own for each test: the app's folder and the term's.
struct Computer(PathBuf, Place);
impl Computer {
    fn new(name: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("ace-folders-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("Uni")).unwrap();
        let place = Place { data: dir.join("app"), paths: Paths { token: dir.join("app/token") } };
        let me = Computer(dir, place);
        me.choose("Uni");
        me
    }
    fn choose(&self, folder: &str) -> Look {
        let _one = CHOOSING.lock().unwrap_or_else(|e| e.into_inner());
        pick(&self.1, "27-01", &self.0.join(folder)).unwrap();
        set(&self.1, "27-01", serde_json::json!({ "all": true }), true).unwrap()
    }
    fn uni(&self, path: &str) -> PathBuf {
        self.0.join("Uni").join(path)
    }
    fn open(&self, job: &Job) -> Folder {
        open(&self.1, "27-01", job).unwrap()
    }
    fn get(&self, cmid: u64, url: &str, bytes: &[u8]) -> Folder {
        fetch(&self.1, "27-01", cmid, &format!("{DOOR}{url}"), |_, part| fresh(part, bytes).map_err(trouble)).unwrap()
    }
    fn pdf(&self, cmid: u64, url: &str, bytes: &[u8]) -> Folder {
        make_pdf(&self.1, "27-01", cmid, &format!("{DOOR}{url}"), "26.8", |_, part| fresh(part, bytes).map_err(trouble)).unwrap()
    }
    fn text(&self, cmid: u64, text: &str, asked: &str, day: &str) -> Folder {
        self.text_read(cmid, text, asked, day, 0)
    }
    fn text_read(&self, cmid: u64, text: &str, asked: &str, day: &str, read: u64) -> Folder {
        write(&self.1, "27-01", cmid, &NewText { text: text.into(), key: text.into(), asked: asked.into(), day: day.into(), facts: Value::Null, read }).unwrap()
    }
    /// Everything there is in the term's folder, without the hidden ones.
    fn tree(&self) -> Vec<String> {
        fn walk(root: &Path, dir: &Path, all: &mut Vec<String>) {
            for e in fs::read_dir(dir).unwrap().flatten().filter(|e| !e.file_name().to_string_lossy().starts_with('.')) {
                if e.file_type().unwrap().is_dir() && fs::read_dir(e.path()).unwrap().count() > 0 { walk(root, &e.path(), all) } else { all.push(relative(root, &e.path())) }
            }
        }
        let mut all = vec![];
        walk(&self.uni(""), &self.uni(""), &mut all);
        all.sort();
        all
    }
    fn read(&self, path: &str) -> String {
        fs::read_to_string(self.uni(path)).unwrap()
    }
    fn write(&self, path: &str, text: &str) {
        fs::create_dir_all(self.uni(path).parent().unwrap()).unwrap();
        fs::write(self.uni(path), text).unwrap();
    }
    fn work(&self, cmid: u64) -> Vec<(String, bool)> {
        one(&self.1, "27-01", cmid).unwrap().work.unwrap().into_iter().map(|w| (w.path, w.edited)).collect()
    }
}
impl Drop for Computer {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn wanted(url: &str, name: &str, at: u64) -> Wanted {
    Wanted { url: format!("{DOOR}{url}"), name: name.into(), at: Some(at), day: format!("2027-01-{at:02}"), ..Default::default() }
}
fn job(cmid: u64, title: &str, files: Vec<Wanted>) -> Job {
    Job { cmid, course: 7, title: title.into(), into: "Física I".into(), files, ..Default::default() }
}

#[test]
fn a_new_assignment_gets_its_folder_once() {
    let c = Computer::new("once");
    let j = job(1, "Taller 1: Vectores", vec![]);
    let f = c.open(&j);
    assert_eq!((f.path.as_str(), f.here), ("Física I/Taller 1 - Vectores", true));
    assert_eq!(c.tree(), ["Física I/Taller 1 - Vectores/My Work", "Física I/Taller 1 - Vectores/Originals", "Física I/Taller 1 - Vectores/Resources"]);
    let memory = c.uni("Física I/Taller 1 - Vectores/.ace-taskboard.json");
    let was = stamp(&memory);
    c.open(&j);
    c.open(&Job { title: "Taller 1 (nuevo nombre)".into(), ..j });
    assert_eq!(c.tree().len(), 3, "a renamed assignment keeps its folder");
    assert_ne!(stamp(&memory), was, "but the new title is noted");
    assert!(!fs::read_to_string(c.0.join("app/folders.json")).unwrap().contains("token"));
}

#[test]
fn a_folder_the_student_had_is_used_only_when_it_can_only_be_that_one() {
    let c = Computer::new("adopt");
    c.write("FISICA I/taller 1/resuelto.pdf", "mío");
    assert_eq!(c.open(&job(1, "Taller 1", vec![])).path, "FISICA I/taller 1");
    assert_eq!(c.read("FISICA I/taller 1/resuelto.pdf"), "mío");
    // Two assignments with one title, and one folder: it isn't known whose.
    c.write("FISICA I/Quiz/a.pdf", "mío");
    let quiz = Job { repeated: true, ..job(2, "Quiz", vec![]) };
    let f = c.open(&quiz);
    assert_eq!((f.here, f.choices.as_slice()), (false, &["Quiz".to_string()][..]));
    assert_eq!(c.open(&Job { choice: Some("Otra".into()), ..quiz.clone() }).choices.len(), 1, "only one of the offered");
    assert_eq!(c.open(&Job { choice: Some("".into()), ..quiz.clone() }).path, "FISICA I/Quiz (2)");
    assert_eq!(c.open(&Job { cmid: 3, choice: Some("Quiz".into()), ..quiz }).path, "FISICA I/Quiz");
    // Two folders that could be it.
    c.write("FISICA I/Ensayo final/a", "");
    c.write("FISICA I/ensayo-final/a", "");
    assert_eq!(c.open(&job(4, "Ensayo final", vec![])).choices.len(), 2);
    assert_eq!(c.open(&job(5, "Taller 1", vec![])).path, "FISICA I/Taller 1", "the other one belongs to an assignment");
}

#[test]
fn names_are_only_names() {
    for (title, name) in [("Taller 1: Vectores", "Taller 1 - Vectores"), ("../../etc", "_"), ("¿Qué es \"X\"? a/b", "¿Qué es X a-b"), ("  ", "Tarea"), ("...", "archivo"), ("Tarea 1.5", "Tarea 1.5")] {
        let got = folder_name(title);
        assert!(got == name || (name == "_" && !got.contains('/') && !got.starts_with('.')), "{title:?} → {got:?}");
    }
    assert!(folder_name(&"ñandú ".repeat(60)).len() <= 100);
    assert_eq!(plain("  Física_I (B) "), plain("fisica i b"));
    assert_eq!(names("Tarea 1.5", true).nth(1).unwrap(), "Tarea 1.5 (2)");
    assert_eq!(names("a.b.pdf", false).nth(1).unwrap(), "a.b (2).pdf");
    let c = Computer::new("names");
    let f = c.open(&job(1, "A", vec![wanted("1", "../../../x.pdf", 1), wanted("2", "Guía.pdf", 1), wanted("3", "guía.pdf", 1), wanted("4", "Guía.docx", 1), wanted("5", "Guía.pptx", 1)]));
    let memory = recall(&c.uni(&f.path)).unwrap();
    let places: Vec<(&str, &str)> = memory.files.iter().map(|k| (k.path.as_str(), k.pdf.as_ref().map_or("", |p| p.path.as_str()))).collect();
    assert_eq!(places[1..], [("Resources/Guía.pdf", ""), ("Resources/guía (2).pdf", ""), ("Originals/Guía.docx", "Resources/Guía (docx).pdf"), ("Originals/Guía.pptx", "Resources/Guía (pptx).pdf")]);
    assert_eq!(Path::new(places[0].0).components().filter(|c| matches!(c, Component::Normal(_))).count(), 2, "{places:?}");
    assert_eq!(Path::new(places[0].0).components().count(), 2, "{places:?}");
}

#[test]
fn a_file_arrives_once_for_each_version() {
    let c = Computer::new("versions");
    let j = |at| job(1, "A", vec![wanted("g", "Guía.pdf", at)]);
    assert_eq!(c.open(&j(3)).files[0].step, "fetch");
    let f = c.get(1, "g", b"uno");
    assert_eq!((f.files[0].step, f.files[0].path.as_deref()), ("ready", Some("Resources/Guía.pdf")));
    fetch(&c.1, "27-01", 1, &format!("{DOOR}g"), |_, _| panic!("it is already here")).unwrap();
    // A new version: the one nobody touched is set aside with its own date.
    assert_eq!(c.open(&j(9)).files[0].step, "fetch");
    assert_eq!(c.read("Física I/A/Resources/Guía.pdf"), "uno", "until the new one is whole");
    c.get(1, "g", b"dos");
    assert_eq!((c.read("Física I/A/Resources/Guía.pdf"), c.read("Física I/A/Originals/Guía (2027-01-03).pdf")), ("dos".into(), "uno".into()));
    // The student writes on it: from then on it is theirs.
    c.write("Física I/A/Resources/Guía.pdf", "dos con mis notas");
    c.open(&j(12));
    let f = c.get(1, "g", b"tres");
    assert_eq!(f.files[0].path.as_deref(), Some("Resources/Guía (2027-01-12).pdf"));
    assert_eq!((c.read("Física I/A/Resources/Guía.pdf"), c.read("Física I/A/Resources/Guía (2027-01-12).pdf")), ("dos con mis notas".into(), "tres".into()));
    assert_eq!(c.work(1), [("Resources/Guía.pdf".to_string(), false)]);
    assert_eq!(fs::read_dir(c.uni("Física I/A/Resources")).unwrap().count(), 2, "nothing half-done is left");
}

#[test]
fn an_older_reading_never_undoes_a_newer_one() {
    let c = Computer::new("late");
    let start = now();
    let at = |read, version| Job { read, ..job(1, "A", vec![wanted("g", "Guía.pdf", version)]) };
    let says = |read, text: &str| {
        c.text_read(1, text, text, "2027-01-10", read);
        c.read("Física I/A/INSTRUCTIONS.md")
    };
    c.open(&at(start - 100, 3));
    c.get(1, "g", b"tres");
    assert_eq!(says(start - 100, "tres"), "tres");
    // The organizer asked Moodle later, with the app closed.
    c.open(&at(start - 10, 5));
    c.get(1, "g", b"cinco");
    assert_eq!(says(start - 10, "cinco"), "cinco");
    // The app opens with what it knew.
    let f = c.open(&at(start - 50, 3));
    assert_eq!((f.files[0].step, f.files[0].at), ("ready", Some(5)));
    assert_eq!(says(start - 50, "tres"), "cinco");
    assert_eq!(c.open(&Job { again: true, ..at(start - 50, 3) }).files[0].at, Some(5), "asking for another try doesn't bring the old list back");
    assert_eq!(c.tree(), ["Física I/A/INSTRUCTIONS.md", "Física I/A/My Work", "Física I/A/Originals/Guía (2027-01-03).pdf", "Física I/A/Originals/INSTRUCTIONS (2027-01-10).md", "Física I/A/Resources/Guía.pdf"]);
    // Reading the same again isn't worth a new date in the folder.
    let kept = || fs::read(c.uni("Física I/A").join(MEMORY)).unwrap();
    let before = kept();
    c.open(&at(start, 5));
    assert!(kept() == before);
    // The next time it asks, it goes on.
    assert_eq!(says(start, "seis"), "seis");
    // A clock that was a day ahead and was put right.
    c.open(&at(start + 24 * 60 * 60 * 1000, 7));
    assert_eq!(c.open(&at(start + 1, 8)).files[0].at, Some(8));
}

#[test]
fn what_the_student_already_had_is_never_written_over() {
    let c = Computer::new("had");
    c.write("Física I/A/Resources/igual.pdf", "igual");
    c.write("Física I/A/Resources/otro.pdf", "mío");
    c.write("Física I/A/INSTRUCTIONS.md", "mis apuntes");
    c.open(&job(1, "A", vec![wanted("i", "igual.pdf", 1), wanted("o", "otro.pdf", 1)]));
    c.get(1, "i", b"igual");
    let f = c.get(1, "o", b"del profesor");
    assert_eq!(f.files.iter().map(|f| f.path.as_deref().unwrap()).collect::<Vec<_>>(), ["Resources/igual.pdf", "Resources/otro (2).pdf"]);
    assert_eq!(c.read("Física I/A/Resources/otro.pdf"), "mío");
    assert_eq!(c.text(1, "de Moodle", "a", "2027-01-01").text.unwrap().path, "INSTRUCTIONS (2).md");
    assert_eq!(c.read("Física I/A/INSTRUCTIONS.md"), "mis apuntes");
}

#[test]
fn what_the_student_takes_away_comes_back_only_if_they_ask() {
    let c = Computer::new("away");
    let j = job(1, "A", vec![wanted("g", "Guía.pdf", 3), wanted("d", "Lab.docx", 3)]);
    c.open(&j);
    c.get(1, "g", b"uno");
    c.get(1, "d", b"doc");
    let f = c.pdf(1, "d", b"%PDF");
    assert_eq!((f.files[1].step, f.files[1].pdf.as_deref(), f.files[1].path.as_deref()), ("ready", Some("Resources/Lab.pdf"), Some("Originals/Lab.docx")));
    c.text(1, "hola", "a", "2027-01-01");
    for gone in ["Resources/Guía.pdf", "Resources/Lab.pdf", "INSTRUCTIONS.md"] {
        fs::remove_file(c.uni("Física I/A").join(gone)).unwrap();
    }
    let f = c.open(&j);
    assert_eq!(f.files.iter().map(|f| f.step).collect::<Vec<_>>(), ["removed", "removed"]);
    assert!(!c.text(1, "hola", "a", "2027-01-02").text.unwrap().here);
    let f = c.open(&Job { again: true, ..j.clone() });
    assert_eq!(f.files.iter().map(|f| f.step).collect::<Vec<_>>(), ["fetch", "convert"]);
    assert!(c.text(1, "hola", "a", "2027-01-02").text.unwrap().here);
    // Moodle hides one of them: the one that is here stays.
    c.get(1, "g", b"uno");
    let f = c.open(&Job { files: vec![j.files[1].clone()], ..j });
    assert!(f.files[0].gone && f.files[0].path.is_some() && c.read("Física I/A/Resources/Guía.pdf") == "uno");
}

#[test]
fn trouble_with_one_file_is_noted_and_the_rest_goes_on() {
    let c = Computer::new("trouble");
    let j = job(1, "A", vec![wanted("g", "Guía.pdf", 3), wanted("d", "Lab.docx", 3)]);
    c.open(&j);
    let bad = |error: &'static str| fetch(&c.1, "27-01", 1, &format!("{DOOR}g"), move |_, _| Err(error.into()));
    let f = bad("Moodle ya no tiene ese archivo.").unwrap();
    assert_eq!((f.files[0].step, f.files[0].error.as_deref()), ("fetch", Some("Moodle ya no tiene ese archivo.")));
    let wait = |f: &Folder| f.files[0].next.map(|at| (at + 30_000 - now()) / 60_000);
    assert_eq!(wait(&f), Some(10));
    assert_eq!(wait(&bad("x").unwrap()), Some(60));
    assert_eq!(wait(&bad("x").unwrap()), None, "after three it waits for the student");
    for general in ["No se pudo conectar a Moodle (x).", files::FULL, files::STOPPED] {
        assert_eq!(bad(general).unwrap_err(), general);
    }
    assert_eq!(recall(&c.uni("Física I/A")).unwrap().files[0].tries, 3, "that isn't the file's fault");
    assert!(c.open(&Job { again: true, ..j.clone() }).files[0].error.is_none());
    c.get(1, "d", b"doc");
    let f = make_pdf(&c.1, "27-01", 1, &format!("{DOOR}d"), "", |_, _| Err(convert::PASSWORD.into())).unwrap();
    assert_eq!((f.files[1].step, f.files[1].next, f.files[1].path.as_deref()), ("convert", None, Some("Originals/Lab.docx")));
    let mut newer = j;
    newer.files[1].at = Some(8);
    assert!(c.open(&newer).files[1].error.is_none(), "another version starts from zero");
}

#[test]
fn a_new_version_of_a_document_gets_a_new_pdf() {
    let c = Computer::new("pdfs");
    let j = |at| job(1, "A", vec![wanted("d", "Lab.docx", at)]);
    c.open(&j(3));
    c.get(1, "d", b"doc 1");
    c.pdf(1, "d", b"%PDF 1");
    make_pdf(&c.1, "27-01", 1, &format!("{DOOR}d"), "", |_, _| panic!("it is already made")).unwrap();
    c.open(&j(5));
    assert_eq!(c.get(1, "d", b"doc 2").files[0].step, "convert");
    assert_eq!(c.read("Física I/A/Resources/Lab.pdf"), "%PDF 1", "until the new one is made");
    c.pdf(1, "d", b"%PDF 2");
    assert_eq!(c.tree(), ["Física I/A/My Work", "Física I/A/Originals/Lab (2027-01-03).docx", "Física I/A/Originals/Lab.docx", "Física I/A/Resources/Lab.pdf"]);
    // The student filled in the teacher's document and wrote on its PDF.
    c.write("Física I/A/Originals/Lab.docx", "resuelto");
    c.write("Física I/A/Resources/Lab.pdf", "%PDF 2 con notas");
    assert_eq!(c.work(1), [("Originals/Lab.docx".to_string(), true)]);
    c.open(&j(9));
    c.get(1, "d", b"doc 3");
    c.pdf(1, "d", b"%PDF 3");
    assert_eq!((c.read("Física I/A/Originals/Lab.docx"), c.read("Física I/A/Resources/Lab.pdf")), ("resuelto".into(), "%PDF 2 con notas".into()));
    assert_eq!((c.read("Física I/A/Originals/Lab (2027-01-09).docx"), c.read("Física I/A/Resources/Lab (2027-01-09).pdf")), ("doc 3".into(), "%PDF 3".into()));
}

#[test]
fn the_instructions_change_without_losing_what_was_written_on_them() {
    let c = Computer::new("text");
    c.open(&job(1, "A", vec![]));
    c.text(1, "uno", "x", "2027-01-01");
    let was = stamp(&c.uni("Física I/A/INSTRUCTIONS.md"));
    c.text(1, "uno", "x", "2027-01-05");
    assert_eq!(stamp(&c.uni("Física I/A/INSTRUCTIONS.md")), was, "the same text isn't written twice");
    c.text(1, "uno, con enlaces", "x", "2027-01-05");
    assert_eq!(c.tree(), ["Física I/A/INSTRUCTIONS.md", "Física I/A/My Work", "Física I/A/Originals", "Física I/A/Resources"]);
    c.text(1, "dos", "y", "2027-01-06");
    assert_eq!((c.read("Física I/A/INSTRUCTIONS.md"), c.read("Física I/A/Originals/INSTRUCTIONS (2027-01-05).md")), ("dos".into(), "uno, con enlaces".into()));
    assert!(c.work(1).is_empty(), "what the app set aside isn't the student's");
    c.write("Física I/A/INSTRUCTIONS.md", "dos\nmis notas");
    let f = c.text(1, "tres", "z", "2027-01-08");
    assert_eq!((c.read("Física I/A/INSTRUCTIONS.md"), f.text.unwrap().path), ("dos\nmis notas".into(), "INSTRUCTIONS (2027-01-08).md".into()));
}

#[test]
fn a_folder_the_student_moves_is_still_the_same() {
    let c = Computer::new("moved");
    let j = job(1, "A", vec![]);
    c.open(&j);
    fs::create_dir_all(c.uni("Ciencias/Física (lunes)")).unwrap();
    fs::rename(c.uni("Física I/A"), c.uni("Ciencias/Física (lunes)/Tarea A")).unwrap();
    assert_eq!(c.open(&j).path, "Ciencias/Física (lunes)/Tarea A");
    assert_eq!(c.open(&job(2, "B", vec![])).path, "Ciencias/Física (lunes)/B", "the next ones go with it");
    // Taken out of the term's folder, or deleted: nothing comes back by itself.
    fs::rename(c.uni("Ciencias/Física (lunes)/Tarea A"), c.0.join("fuera")).unwrap();
    let f = c.open(&j);
    assert_eq!((f.here, f.path.as_str()), (false, "Ciencias/Física (lunes)/Tarea A"));
    assert!(!look(&c.1, "27-01").folders.iter().find(|f| f.cmid == 1).unwrap().here);
    assert_eq!(locate(&c.1, "27-01", Some(1), None).unwrap_err(), NO_FOLDER);
    assert_eq!(c.open(&Job { again: true, ..j }).path, "Ciencias/Física (lunes)/A");
}

#[test]
fn a_copy_of_a_folder_doesnt_take_its_place() {
    let c = Computer::new("copy");
    let j = job(1, "B", vec![]);
    c.open(&j);
    fs::create_dir_all(c.uni("Física I/A (copia)")).unwrap();
    fs::copy(c.uni("Física I/B/.ace-taskboard.json"), c.uni("Física I/A (copia)/.ace-taskboard.json")).unwrap();
    assert_eq!(c.open(&j).path, "Física I/B");
    let all: Vec<_> = look(&c.1, "27-01").folders.into_iter().map(|f| f.path).collect();
    assert_eq!(all, ["Física I/B"]);
}

#[cfg(unix)]
#[test]
fn a_link_never_leads_outside() {
    let c = Computer::new("links");
    fs::create_dir_all(c.0.join("fuera/A")).unwrap();
    std::os::unix::fs::symlink(c.0.join("fuera"), c.uni("Física I")).unwrap();
    assert!(open(&c.1, "27-01", &job(1, "A", vec![])).unwrap_err().contains("enlace"));
    fs::remove_file(c.uni("Física I")).unwrap();
    c.open(&job(1, "A", vec![wanted("g", "Guía.pdf", 1)]));
    fs::remove_dir(c.uni("Física I/A/Resources")).unwrap();
    std::os::unix::fs::symlink(c.0.join("fuera"), c.uni("Física I/A/Resources")).unwrap();
    assert!(fetch(&c.1, "27-01", 1, &format!("{DOOR}g"), |_, part| fresh(part, b"x").map_err(trouble)).unwrap_err().contains("enlace"));
    assert_eq!(fs::read_dir(c.0.join("fuera")).unwrap().count(), 1);
    for no in ["../../fuera", "/etc/passwd", "Resources/A", "nada.pdf"] {
        assert!(locate(&c.1, "27-01", Some(1), Some(no)).is_err(), "{no}");
    }
    assert!(locate(&c.1, "27-01", Some(1), Some("My Work")).is_ok());
}

#[test]
fn a_disk_that_isnt_there_is_not_an_empty_one() {
    let c = Computer::new("disk");
    let j = job(1, "A", vec![]);
    c.open(&j);
    fs::rename(c.uni(""), c.0.join("desconectado")).unwrap();
    let l = look(&c.1, "27-01");
    assert_eq!((l.ready, l.folders.len(), l.folders[0].here), (false, 1, false));
    assert_eq!(open(&c.1, "27-01", &j).unwrap_err(), NO_ROOT);
    assert!(!c.uni("").exists());
    fs::rename(c.0.join("desconectado"), c.uni("")).unwrap();
    assert!(c.open(&j).here);
}

#[test]
fn the_students_files_are_told_apart() {
    let c = Computer::new("work");
    c.open(&job(1, "A", vec![wanted("g", "Guía.pdf", 1), Wanted { picture: true, ..wanted("p", "foto.png", 1) }]));
    c.get(1, "g", b"x");
    assert_eq!(c.get(1, "p", b"y").files.iter().find(|f| f.picture).unwrap().path.as_deref(), Some("Resources/Images/foto.png"));
    c.text(1, "hola", "a", "2027-01-01");
    for mine in ["My Work/Resolución.pdf", "Borrador.docx", "My Work/código/a.py", "Resources/apunte.txt", "My Work/~$Resolución.docx", "My Work/.oculto", "My Work/video.mp4.part"] {
        c.write(&format!("Física I/A/{mine}"), "z");
    }
    let mut all: Vec<_> = c.work(1).into_iter().map(|w| w.0).collect();
    assert!(all[..2].iter().all(|p| p.starts_with("My Work/")), "{all:?}");
    all.sort();
    assert_eq!(all, ["Borrador.docx", "My Work/Resolución.pdf", "My Work/código/a.py", "Resources/apunte.txt"]);

    // One of them dragged from the file manager is recognised, also through a link to the folder.
    let called = |file: PathBuf| called(&c.1, "27-01", 1, &file);
    assert_eq!(called(c.uni("Física I/A/My Work/código/a.py")).as_deref(), Some("My Work/código/a.py"));
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(c.uni("Física I"), c.0.join("atajo")).unwrap();
        assert_eq!(called(c.0.join("atajo/A/Borrador.docx")).as_deref(), Some("Borrador.docx"));
    }
    c.write("Física I/otro.pdf", "z");
    for no in ["Física I/A/Resources/Guía.pdf", "Física I/A/INSTRUCTIONS.md", "Física I/otro.pdf", "Física I/A/My Work", "no hay.pdf"] {
        assert_eq!(called(c.uni(no)), None, "{no}");
    }
}

#[test]
fn choosing_the_folder() {
    let c = Computer::new("pick");
    c.open(&job(1, "A", vec![]));
    let _one = CHOOSING.lock().unwrap_or_else(|e| e.into_inner());
    for no in [PathBuf::from("/"), std::env::home_dir().unwrap(), c.0.join("no hay")] {
        assert!(pick(&c.1, "27-01", &no).is_err(), "{no:?}");
    }
    fs::create_dir_all(c.0.join("Otra/Física I")).unwrap();
    let seen = pick(&c.1, "27-01", &c.0.join("Otra")).unwrap();
    assert_eq!((seen.dirs, seen.folders.len()), (vec!["Física I".to_string()], 0));
    assert_eq!(look(&c.1, "27-01").folders.len(), 1, "nothing changes until they say yes");
    assert!(set(&c.1, "27-02", Value::Null, true).is_err(), "what was chosen is for one term");
    let l = set(&c.1, "27-01", serde_json::json!({ "all": false }), true).unwrap();
    assert_eq!((l.folders.len(), &l.options["all"]), (0, &Value::Bool(false)));
    assert!(c.uni("Física I/A/My Work").exists(), "what was in the other one stays there");
    // If the student moves it, it is recognised.
    fs::rename(c.uni("Física I/A"), c.0.join("Otra/Física I/A")).unwrap();
    assert_eq!(look(&c.1, "27-01").folders[0].path, "Física I/A");
    assert!(look(&c.1, "27-02").before && look(&c.1, "27-02").root.is_none());
    assert_eq!(near(&c.1, "27-02"), Some(c.0.canonicalize().unwrap()));
    assert!(setup(&c.1).app.exists());
}

#[test]
fn the_organizer_waits_for_its_turn() {
    let c = Computer::new("turn");
    let app = turn(&c.1, true).unwrap();
    let other = turn(&c.1, true).unwrap();
    assert!(turn(&c.1, false).is_none());
    drop((app, other));
    assert!(turn(&c.1, false).is_some());
}

#[test]
fn it_is_asked_the_same_from_the_page_and_from_the_organizer() {
    let c = Computer::new("asked");
    let ask = |json: &str| answer(&c.1, serde_json::from_str(json).unwrap());
    let f = ask(r#"{"do":"open","term":"27-01","job":{"cmid":9,"course":7,"title":"A","into":"Física I","repeated":false,"files":[{"url":"inline:1","name":"imagen.png","at":null,"bytes":null,"picture":true,"day":"2027-01-01"}]}}"#).unwrap();
    assert_eq!((&f["path"], &f["files"][0]["step"]), (&Value::from("Física I/A"), &Value::from("fetch")));
    let f = ask(r#"{"do":"fetch","term":"27-01","cmid":9,"url":"inline:1","inline":"aG9sYQ=="}"#).unwrap();
    assert_eq!(f["files"][0]["path"], "Resources/Images/imagen.png");
    assert_eq!(c.read("Física I/A/Resources/Images/imagen.png"), "hola");
    assert_eq!(ask(r#"{"do":"look","term":"27-01"}"#).unwrap()["folders"][0]["here"], true);
    assert_eq!(ask(r#"{"do":"folder","term":"27-01","cmid":9}"#).unwrap()["work"], serde_json::json!([]));
}
