//! The app's own network calls, done in Rust so they work the same on desktop and
//! Android without CORS: ULatina's Moodle (whose server forgets its intermediate
//! certificate, so the chain is bundled) and the board's AI backend on Vercel.

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::Duration;

pub const MOODLE: &str = "https://moodle.ulatina.edu.pa";
pub const BACKEND: &str = "https://ace-task-board.vercel.app";

const ROOT_R46: &[u8] = include_bytes!("../assets/sectigo-root-r46.pem");
const DV_R36: &[u8] = include_bytes!("../assets/sectigo-dv-r36.pem");

fn agent(pinned: bool, ua: &str, secs: u64) -> ureq::Agent {
    use ureq::tls::{Certificate, RootCerts, TlsConfig};
    let roots = if pinned {
        let certs: Vec<Certificate<'static>> = [ROOT_R46, DV_R36].iter().filter_map(|p| Certificate::from_pem(p).ok()).collect();
        RootCerts::new_with_certs(&certs)
    } else {
        RootCerts::WebPki
    };
    ureq::Agent::config_builder()
        .tls_config(TlsConfig::builder().root_certs(roots).build())
        .timeout_global(Some(Duration::from_secs(secs)))
        .http_status_as_error(false)
        .user_agent(ua)
        .build()
        .into()
}

/// Pinned chain first, then the standard roots in case ULatina ever changes provider.
pub fn moodle_agents() -> &'static [ureq::Agent] {
    static A: OnceLock<Vec<ureq::Agent>> = OnceLock::new();
    A.get_or_init(|| vec![agent(true, "MoodleMobile", 60), agent(false, "MoodleMobile", 60)])
}

fn moodle_post(path: &str, form: &[(String, String)]) -> Result<Value, String> {
    let mut last = String::new();
    for a in moodle_agents() {
        match a.post(&format!("{MOODLE}{path}")).send_form(form.iter().map(|(k, v)| (k.as_str(), v.as_str()))) {
            Ok(mut r) => {
                let body = r.body_mut().read_to_string().map_err(|e| format!("Respuesta inválida de Moodle: {e}"))?;
                return serde_json::from_str(&body).map_err(|_| "Moodle respondió algo inesperado.".to_string());
            }
            Err(e) => last = e.to_string(),
        }
    }
    Err(format!("No se pudo conectar a Moodle ({last})."))
}

// ---------------------------------------------------------------- token

pub struct Paths {
    pub token: PathBuf,
}

/// The app's own token, else (desktop) the one Burden Over saved.
pub fn read_token(p: &Paths) -> Option<String> {
    let shared = std::env::var_os("HOME").map(|home| {
        let cfg = std::env::var_os("XDG_CONFIG_HOME").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(home).join(".config"));
        cfg.join("moodle-opinion-bot").join("token")
    });
    first_token(&p.token, shared.as_deref())
}

/// The app's own file decides whenever it exists. Empty means "disconnected here", so
/// disconnecting works on a computer where Burden Over still has a session.
fn first_token(own: &Path, shared: Option<&Path>) -> Option<String> {
    let text = std::fs::read_to_string(own).ok().or_else(|| std::fs::read_to_string(shared?).ok())?;
    Some(text.trim().to_string()).filter(|t| !t.is_empty())
}

/// Only this user can read it, from the moment it exists.
pub fn write_token(p: &Paths, token: &str) -> Result<(), String> {
    if let Some(dir) = p.token.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let mut how = std::fs::OpenOptions::new();
    how.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut how, 0o600);
    how.open(&p.token).and_then(|mut f| f.write_all(token.as_bytes())).map_err(|e| e.to_string())
}

pub fn login(p: &Paths, username: &str, password: &str) -> Result<(), String> {
    let v = moodle_post(
        "/login/token.php",
        &[
            ("username".into(), username.trim().into()),
            ("password".into(), password.into()),
            ("service".into(), "moodle_mobile_app".into()),
        ],
    )?;
    let token = v.get("token").and_then(Value::as_str).ok_or_else(|| v.get("error").and_then(Value::as_str).unwrap_or("No se pudo iniciar sesión.").to_string())?;
    write_token(p, token)
}

/// Everything the interface may ask Moodle for. Reading only: nothing in this list can
/// change a grade, a submission or anything else. Same list as lib/moodle/functions.ts.
pub const READ_FUNCTIONS: &[&str] = &[
    "core_webservice_get_site_info",
    "core_enrol_get_users_courses",
    "core_calendar_get_action_events_by_timesort",
    "core_completion_get_activities_completion_status",
    "gradereport_user_get_grade_items",
    "mod_assign_get_assignments",
    "mod_assign_get_submission_status",
    "mod_quiz_get_quizzes_by_courses",
    "mod_quiz_get_user_attempts",
    "mod_feedback_get_feedbacks_by_courses",
    "mod_feedback_get_feedback_access_information",
];

/// Answering an opinion survey, the one thing this app sends to Moodle. Only the
/// `moodle_survey` command reaches these, and only a click on a rating calls it.
pub const SURVEY_FUNCTIONS: &[&str] = &["mod_feedback_launch_feedback", "mod_feedback_get_page_items", "mod_feedback_process_page"];

/// One web-service call; `pairs` already flattened Moodle-style by the caller.
pub fn rest(p: &Paths, allowed: &[&str], pairs: Vec<(String, String)>) -> Result<Value, String> {
    check(allowed, &pairs)?;
    let token = read_token(p).ok_or("Moodle no está conectado.")?;
    let mut form = vec![("wstoken".to_string(), token), ("moodlewsrestformat".to_string(), "json".to_string())];
    form.extend(pairs);
    moodle_post("/webservice/rest/server.php", &form)
}

/// Exactly one function, from the list, and no way to smuggle another token or format.
fn check(allowed: &[&str], pairs: &[(String, String)]) -> Result<(), String> {
    let mut functions = pairs.iter().filter(|(k, _)| k == "wsfunction");
    let (first, more) = (functions.next(), functions.next());
    match (first, more) {
        (Some((_, f)), None) if allowed.contains(&f.as_str()) => {}
        (Some((_, f)), None) => return Err(format!("Función de Moodle no permitida: {f}")),
        _ => return Err("Llamada a Moodle mal formada.".into()),
    }
    if pairs.iter().any(|(k, _)| k == "wstoken" || k == "moodlewsrestformat") {
        return Err("Llamada a Moodle mal formada.".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pairs(list: &[(&str, &str)]) -> Vec<(String, String)> {
        list.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect()
    }

    #[test]
    fn disconnecting_wins_over_a_shared_session() {
        let dir = std::env::temp_dir().join(format!("ace-token-{}", std::process::id()));
        let (own, shared) = (Paths { token: dir.join("app/moodle-token") }, dir.join("burden-over"));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&shared, "shared\n").unwrap();
        assert_eq!(first_token(&own.token, None), None);
        assert_eq!(first_token(&own.token, Some(&shared)).as_deref(), Some("shared"));
        write_token(&own, "mine").unwrap();
        assert_eq!(first_token(&own.token, Some(&shared)).as_deref(), Some("mine"));
        #[cfg(unix)]
        assert_eq!(std::os::unix::fs::PermissionsExt::mode(&std::fs::metadata(&own.token).unwrap().permissions()) & 0o777, 0o600);
        write_token(&own, "").unwrap();
        assert_eq!(first_token(&own.token, Some(&shared)), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn only_listed_functions_pass() {
        assert!(check(READ_FUNCTIONS, &pairs(&[("wsfunction", "gradereport_user_get_grade_items"), ("courseid", "1")])).is_ok());
        for f in ["mod_assign_save_submission", "mod_assign_submit_for_grading", "core_grades_update_grades", "mod_quiz_start_attempt", ""] {
            assert!(check(READ_FUNCTIONS, &pairs(&[("wsfunction", f)])).is_err(), "{f}");
        }
    }

    #[test]
    fn reading_and_answering_never_mix() {
        for f in SURVEY_FUNCTIONS {
            assert!(!READ_FUNCTIONS.contains(f));
            assert!(check(READ_FUNCTIONS, &pairs(&[("wsfunction", f)])).is_err());
            assert!(check(SURVEY_FUNCTIONS, &pairs(&[("wsfunction", f)])).is_ok());
        }
    }

    #[test]
    fn nothing_can_be_smuggled_in() {
        assert!(check(READ_FUNCTIONS, &pairs(&[("wsfunction", "core_webservice_get_site_info"), ("wsfunction", "mod_assign_save_submission")])).is_err());
        assert!(check(READ_FUNCTIONS, &pairs(&[("wsfunction", "core_webservice_get_site_info"), ("wstoken", "x")])).is_err());
        assert!(check(READ_FUNCTIONS, &pairs(&[("courseid", "1")])).is_err());
    }
}

// ---------------------------------------------------------------- backend (AI import)

#[derive(Deserialize)]
pub struct FilePart {
    field: String,
    filename: String,
    mime: String,
    base64: String,
}

#[derive(Serialize)]
pub struct Reply {
    status: u16,
    body: String,
}

/// multipart/form-data POST to the board's backend (the PDF → tasks AI routes).
pub fn backend_post(path: &str, fields: Vec<(String, String)>, file: Option<FilePart>) -> Result<Reply, String> {
    if !path.starts_with("/api/") {
        return Err("ruta no permitida".into());
    }
    let boundary = format!("----ace{:x}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
    let mut body: Vec<u8> = Vec::new();
    for (k, v) in &fields {
        body.extend(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n").as_bytes());
    }
    if let Some(f) = file {
        let bytes = base64::engine::general_purpose::STANDARD.decode(f.base64.as_bytes()).map_err(|e| e.to_string())?;
        let name = f.filename.replace('"', "");
        body.extend(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{}\"; filename=\"{name}\"\r\nContent-Type: {}\r\n\r\n", f.field, f.mime).as_bytes());
        body.extend(bytes);
        body.extend(b"\r\n");
    }
    body.extend(format!("--{boundary}--\r\n").as_bytes());

    static A: OnceLock<ureq::Agent> = OnceLock::new();
    let mut r = A
        .get_or_init(|| agent(false, "ACE-Taskboard", 120))
        .post(&format!("{BACKEND}{path}"))
        .header("content-type", &format!("multipart/form-data; boundary={boundary}"))
        .send(&body[..])
        .map_err(|e| format!("No se pudo conectar con el servidor ({e})."))?;
    let status = r.status().as_u16();
    let body = r.body_mut().read_to_string().map_err(|e| e.to_string())?;
    Ok(Reply { status, body })
}
