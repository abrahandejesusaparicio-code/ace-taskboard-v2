#[cfg(desktop)]
mod back;
#[cfg(desktop)]
mod convert;
#[cfg(desktop)]
mod dropped;
mod files;
#[cfg(desktop)]
mod folders;
mod handin;
mod net;
#[cfg(all(portal, target_os = "linux"))]
#[path = "../../private/portal/native/portal.rs"]
mod portal;
mod session;
#[cfg(any(target_os = "linux", target_os = "android"))]
mod update;

use tauri::Manager;
#[cfg(desktop)]
use tauri::window::Color;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FsExt, OpenOptions};
use tauri_plugin_opener::OpenerExt;

fn paths(app: &tauri::AppHandle) -> Result<net::Paths, String> {
  let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
  Ok(net::Paths { token: dir.join("moodle-token") })
}

fn session_file(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
  Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("session"))
}

/// Blocking network work off the main thread.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
  tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

/// The session of the board's account. The password never comes here.
#[tauri::command]
async fn session_read(app: tauri::AppHandle) -> Result<Option<String>, String> {
  let file = session_file(&app)?;
  blocking(move || session::read(&file)).await
}

#[tauri::command]
async fn session_write(app: tauri::AppHandle, text: Option<String>) -> Result<(), String> {
  let file = session_file(&app)?;
  blocking(move || session::write(&file, text.as_deref())).await
}

/// Signing in with Google happens in the browser, and this computer waits for it to come back.
#[cfg(desktop)]
#[tauri::command]
async fn back_open() -> Result<u16, String> {
  blocking(back::open).await
}

#[cfg(desktop)]
#[tauri::command]
async fn back_wait(app: tauri::AppHandle, trip: String) -> Result<Option<String>, String> {
  let found = blocking(move || back::wait(&trip, std::time::Duration::from_secs(600))).await?;
  if let Some(window) = app.get_webview_window("main").filter(|_| found.is_some()) {
    let _ = window.set_focus();
  }
  Ok(found)
}

#[cfg(desktop)]
#[tauri::command]
fn back_stop() {
  back::stop();
}

#[tauri::command]
fn moodle_connected(app: tauri::AppHandle) -> Result<bool, String> {
  Ok(net::read_token(&paths(&app)?).is_some())
}

#[tauri::command]
async fn moodle_login(app: tauri::AppHandle, username: String, password: String) -> Result<(), String> {
  let p = paths(&app)?;
  blocking(move || net::login(&p, &username, &password)).await
}

#[tauri::command]
fn moodle_logout(app: tauri::AppHandle) -> Result<(), String> {
  net::write_token(&paths(&app)?, "")
}

#[tauri::command]
async fn moodle_rest(app: tauri::AppHandle, pairs: Vec<(String, String)>) -> Result<serde_json::Value, String> {
  let p = paths(&app)?;
  blocking(move || net::rest(&p, net::READ_FUNCTIONS, pairs)).await
}

/// Answers an opinion survey. Separate from `moodle_rest` so that reading can never write.
#[tauri::command]
async fn moodle_survey(app: tauri::AppHandle, pairs: Vec<(String, String)>) -> Result<serde_json::Value, String> {
  let p = paths(&app)?;
  blocking(move || net::rest(&p, net::SURVEY_FUNCTIONS, pairs)).await
}

/// Hands in an assignment: saves the files that went up, or sends the draft. Separate for the same reason.
#[tauri::command]
async fn moodle_submit(app: tauri::AppHandle, pairs: Vec<(String, String)>) -> Result<serde_json::Value, String> {
  let p = paths(&app)?;
  blocking(move || net::rest(&p, net::SUBMIT_FUNCTIONS, pairs)).await
}

/// Takes one file to a draft area of Moodle's, and says how it goes.
#[tauri::command]
async fn moodle_upload(app: tauri::AppHandle, from: handin::Source, area: u64, told: tauri::ipc::Channel<u64>) -> Result<handin::Uploaded, String> {
  let (p, cache, outbox) = (paths(&app)?, copies(&app)?, outbox(&app)?);
  blocking(move || {
    handin::upload(&p, &cache, &outbox, &from, area, move |n| {
      let _ = told.send(n);
    })
  })
  .await
}

#[tauri::command]
fn moodle_upload_stop() {
  handin::stop();
}

/// Where the files that wait to be handed in are. On Android, inside the folder that Files.kt can show from.
fn outbox(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
  let data = app.path().app_data_dir().map_err(|e| e.to_string())?;
  Ok(if cfg!(target_os = "android") { data.join("files/outbox") } else { data.join("outbox") })
}

#[tauri::command]
async fn outbox_list(app: tauri::AppHandle) -> Result<Vec<(u64, Vec<handin::Waiting>)>, String> {
  let root = outbox(&app)?;
  blocking(move || Ok(handin::list(&root, std::time::SystemTime::now()))).await
}

#[tauri::command]
async fn outbox_add(app: tauri::AppHandle, piece: handin::Piece) -> Result<Option<handin::Waiting>, String> {
  let root = outbox(&app)?;
  blocking(move || handin::add(&root, &piece)).await
}

/// Puts there one of the files in the assignment's folder, as it is now.
#[cfg(desktop)]
#[tauri::command]
async fn outbox_take(app: tauri::AppHandle, term: String, cmid: u64, path: String, name: String) -> Result<handin::Waiting, String> {
  let (root, place) = (outbox(&app)?, place(&app)?);
  blocking(move || handin::take(&root, cmid, &name, Some(&path), &folders::locate(&place, &term, Some(cmid), Some(&path))?)).await
}

/// Puts there one that was dragged onto the window. If it comes from the assignment's folder, it stays tied to it.
#[cfg(desktop)]
#[tauri::command]
async fn outbox_dropped(app: tauri::AppHandle, term: Option<String>, cmid: u64, which: usize, name: String) -> Result<handin::Waiting, String> {
  let (root, place, file) = (outbox(&app)?, place(&app)?, app.state::<dropped::Dropped>().get(which)?);
  blocking(move || {
    let path = term.and_then(|term| folders::called(&place, &term, cmid, &file));
    handin::take(&root, cmid, &name, path.as_deref(), &file)
  })
  .await
}

/// What one of those has inside, when it is the page that reads it.
#[cfg(desktop)]
#[tauri::command]
async fn dropped_read(app: tauri::AppHandle, which: usize) -> Result<tauri::ipc::Response, String> {
  let file = app.state::<dropped::Dropped>().get(which)?;
  blocking(move || std::fs::read(file).map(tauri::ipc::Response::new).map_err(|e| format!("No se pudo leer el archivo ({e})."))).await
}

#[tauri::command]
async fn outbox_remove(app: tauri::AppHandle, cmid: u64, name: String) -> Result<(), String> {
  let root = outbox(&app)?;
  blocking(move || handin::remove(&root, cmid, &name)).await
}

/// One assignment's, once it is handed in, or all of them when the student deletes what this device keeps.
#[tauri::command]
async fn outbox_clear(app: tauri::AppHandle, cmid: Option<u64>) -> Result<(), String> {
  let root = outbox(&app)?;
  blocking(move || cmid.map_or_else(|| files::forget(&root), |c| handin::clear(&root, c))).await
}

/// Opens one of them, to look at it before sending. On Android it answers where it is, as `moodle_open`.
#[tauri::command]
async fn outbox_open(app: tauri::AppHandle, cmid: u64, name: String) -> Result<Option<String>, String> {
  if !files::can_open(&name) {
    return Err("Ese tipo de archivo no se puede abrir desde aquí.".into());
  }
  let root = outbox(&app)?;
  let path = handin::find(&root, cmid, &name)?;
  if cfg!(target_os = "android") {
    return Ok(path.strip_prefix(&root).ok().map(|c| c.to_string_lossy().into_owned()));
  }
  app.opener().open_path(path.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())?;
  Ok(None)
}

/// Asks where to save it and writes it there. None when the student changes their mind.
fn save_as(app: &tauri::AppHandle, name: &str, mut from: impl std::io::Read) -> Result<Option<String>, String> {
  let ask = app.dialog().file().set_file_name(name);
  // Otherwise it opens wherever the app was started from.
  #[cfg(desktop)]
  let ask = if let Ok(dir) = app.path().download_dir() { ask.set_directory(dir) } else { ask };
  let Some(target) = ask.blocking_save_file() else { return Ok(None) };
  let mut how = OpenOptions::new();
  how.write(true).create(true).truncate(true);
  let mut to = app.fs().open(target.clone(), how).map_err(|e| e.to_string())?;
  std::io::copy(&mut from, &mut to).map_err(|e| e.to_string())?;
  Ok(Some(target.to_string()))
}

#[tauri::command]
async fn save_file(app: tauri::AppHandle, name: String, text: String) -> Result<Option<String>, String> {
  blocking(move || save_as(&app, &name, text.as_bytes())).await
}

/// Where the copies of Moodle's files are. On Android, Files.kt opens them from there.
fn copies(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
  Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join("moodle"))
}

/// Opens a file of Moodle's with the computer's own app. On Android it answers where the
/// copy is, and the page asks Files.kt to open it.
#[tauri::command]
async fn moodle_open(app: tauri::AppHandle, file: files::Wanted) -> Result<Option<String>, String> {
  if !files::can_open(&file.name) {
    return Err("Ese tipo de archivo solo se puede guardar.".into());
  }
  let (p, root) = (paths(&app)?, copies(&app)?);
  blocking(move || {
    let copy = files::fetch(&p, &root, &file)?;
    if cfg!(target_os = "android") {
      return Ok(copy.strip_prefix(&root).ok().map(|c| c.to_string_lossy().into_owned()));
    }
    app.opener().open_path(copy.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())?;
    Ok(None)
  })
  .await
}

/// Saves a file of Moodle's wherever the student says. None when they change their mind.
#[tauri::command]
async fn moodle_save(app: tauri::AppHandle, file: files::Wanted) -> Result<Option<String>, String> {
  let (p, root) = (paths(&app)?, copies(&app)?);
  blocking(move || {
    let copy = files::fetch(&p, &root, &file)?;
    let name = copy.file_name().unwrap_or_default().to_string_lossy();
    save_as(&app, &name, std::fs::File::open(&copy).map_err(|e| e.to_string())?)
  })
  .await
}

/// A picture inside a teacher's text.
#[tauri::command]
async fn moodle_picture(app: tauri::AppHandle, file: files::Wanted) -> Result<tauri::ipc::Response, String> {
  let (p, root) = (paths(&app)?, copies(&app)?);
  blocking(move || files::picture(&p, &root, &file).map(tauri::ipc::Response::new)).await
}

#[tauri::command]
async fn moodle_forget_files(app: tauri::AppHandle) -> Result<(), String> {
  let root = copies(&app)?;
  blocking(move || files::forget(&root)).await
}

/// The version that was offered, to install that one and no other.
#[cfg(any(target_os = "linux", target_os = "android"))]
#[derive(Default)]
struct Offered(std::sync::Mutex<Option<update::Release>>);

/// Where this app's new versions are, if it looks for them. A program still being worked on doesn't.
#[cfg(any(target_os = "linux", target_os = "android"))]
fn releases(app: &tauri::AppHandle) -> Result<&'static str, String> {
  let at_work = cfg!(debug_assertions) || cfg!(desktop) && tauri::process::current_binary(&app.env()).map_or(true, |p| p.components().any(|c| c.as_os_str() == "target"));
  update::RELEASES.filter(|_| !at_work).ok_or_else(|| "Esta copia de la app no se actualiza sola.".into())
}

#[cfg(any(target_os = "linux", target_os = "android"))]
fn updates(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
  Ok(app.path().app_cache_dir().map_err(|e| e.to_string())?.join("updates"))
}

#[cfg(any(target_os = "linux", target_os = "android"))]
#[tauri::command]
async fn update_look(app: tauri::AppHandle) -> Result<Option<update::Newer>, String> {
  let from = releases(&app)?;
  blocking(move || {
    let found = update::look(from, update::KEY, env!("CARGO_PKG_VERSION"))?;
    let about = found.as_ref().map(update::Release::about);
    *app.state::<Offered>().0.lock().map_err(|e| e.to_string())? = found;
    Ok(about)
  })
  .await
}

/// Downloads it. On the computer it also takes this program's place, and starting again is all that
/// is left. On Android it answers what its file is called, and Files.kt has the phone install it.
#[cfg(any(target_os = "linux", target_os = "android"))]
#[tauri::command]
async fn update_get(app: tauri::AppHandle, told: tauri::ipc::Channel<u64>) -> Result<Option<String>, String> {
  let (from, dir) = (releases(&app)?, updates(&app)?);
  blocking(move || {
    let release = app.state::<Offered>().0.lock().map_err(|e| e.to_string())?.clone().ok_or("No se encontraron las versiones publicadas.")?;
    let file = update::fetch(from, &release, &dir, update::going(), move |n| {
      let _ = told.send(n);
    })?;
    #[cfg(target_os = "android")]
    return Ok(file.file_name().map(|n| n.to_string_lossy().into_owned()));
    #[cfg(target_os = "linux")]
    {
      let program = tauri::process::current_binary(&app.env()).map_err(|e| e.to_string())?;
      let done = update::replace(&file, &program, &release.version);
      update::clean(&dir);
      done.map(|()| None)
    }
  })
  .await
}

#[cfg(any(target_os = "linux", target_os = "android"))]
#[tauri::command]
fn update_stop() {
  update::stop();
}

#[cfg(target_os = "linux")]
#[tauri::command]
fn update_restart(app: tauri::AppHandle) {
  app.request_restart();
}

/// Moodle and the other sites open in the browser, never inside the app.
#[tauri::command]
async fn open_link(app: tauri::AppHandle, url: String) -> Result<(), String> {
  if !is_web(&url) {
    return Err("Ese enlace no es una página web.".into());
  }
  app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

fn is_web(url: &str) -> bool {
  tauri::Url::parse(url).is_ok_and(|u| matches!(u.scheme(), "https" | "http") && u.has_host())
}

/// The window only shows the app. Anything else that opened there would take its place, with no way back.
fn is_ours(url: &tauri::Url) -> bool {
  let dev = cfg!(debug_assertions) && url.host_str() == Some("localhost");
  dev || url.scheme() == "tauri" || url.host_str() == Some("tauri.localhost")
}

#[cfg(desktop)]
fn place(app: &tauri::AppHandle) -> Result<folders::Place, String> {
  Ok(folders::Place { data: app.path().app_data_dir().map_err(|e| e.to_string())?, paths: paths(app)? })
}

/// The folders of the term. The organizer asks the same things, by `serve_folders`.
#[cfg(desktop)]
#[tauri::command]
async fn folders(app: tauri::AppHandle, ask: folders::Ask) -> Result<serde_json::Value, String> {
  let place = place(&app)?;
  blocking(move || folders::answer(&place, ask)).await
}

/// The student chooses the term's folder in the system's window. None when they change their mind.
#[cfg(desktop)]
#[tauri::command]
async fn folders_pick(app: tauri::AppHandle, term: String) -> Result<Option<folders::Look>, String> {
  let place = place(&app)?;
  blocking(move || {
    let ask = app.dialog().file();
    let start = folders::near(&place, &term).or_else(|| app.path().document_dir().ok());
    let ask = if let Some(dir) = start { ask.set_directory(dir) } else { ask };
    let Some(chosen) = ask.blocking_pick_folder() else { return Ok(None) };
    folders::pick(&place, &term, &chosen.into_path().map_err(|e| e.to_string())?).map(Some)
  })
  .await
}

/// Opens the term's folder, an assignment's or a file in it.
#[cfg(desktop)]
#[tauri::command]
async fn folders_show(app: tauri::AppHandle, term: String, cmid: Option<u64>, path: Option<String>) -> Result<(), String> {
  let place = place(&app)?;
  blocking(move || {
    let at = folders::locate(&place, &term, cmid, path.as_deref())?;
    // A program, for example, isn't opened: it is shown in its folder.
    let shown = if at.is_dir() || files::can_open(&at.to_string_lossy()) { app.opener().open_path(at.to_string_lossy(), None::<&str>) } else { app.opener().reveal_item_in_dir(&at) };
    shown.map_err(|e| e.to_string())
  })
  .await
}

#[cfg(desktop)]
#[tauri::command]
fn folders_stop() {
  folders::stop();
}

/// The same, without a window: a question in each line that comes in, an answer in each line
/// that goes out. For the organizer (lib/folders/organizer.ts), while the app is closed.
#[cfg(target_os = "linux")]
pub fn serve_folders() {
  use std::io::{BufRead, Write};
  // The same places as `place`, which needs a running app.
  let base = |variable: &str, usual: &str| std::env::var_os(variable).map(std::path::PathBuf::from).filter(|p| p.is_absolute()).or_else(|| Some(std::env::home_dir()?.join(usual)));
  let (Some(data), Some(config)) = (base("XDG_DATA_HOME", ".local/share"), base("XDG_CONFIG_HOME", ".config")) else { return };
  let name = context().config().identifier.clone();
  let place = folders::Place { data: data.join(&name), paths: net::Paths { token: config.join(&name).join("moodle-token") } };
  let Some(_turn) = folders::turn(&place, false) else {
    println!("{}", serde_json::json!({ "open": true }));
    return;
  };
  for line in std::io::stdin().lock().lines().map_while(Result::ok) {
    let said = serde_json::from_str(&line).map_err(|e| e.to_string()).and_then(|ask| folders::answer(&place, ask));
    println!("{}", match said {
      Ok(ok) => serde_json::json!({ "ok": ok }),
      Err(no) => serde_json::json!({ "no": no }),
    });
    let _ = std::io::stdout().flush();
  }
}

fn context() -> tauri::Context {
  tauri::generate_context!()
}

/// An empty file that is there when the app was left in its dark theme.
fn dark_mark(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
  Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("dark"))
}

/// The page says which theme it shows, so that next time the window opens already in that color.
/// On Android, MainActivity.kt does it.
#[tauri::command]
fn look(app: tauri::AppHandle, dark: bool) -> Result<(), String> {
  let mark = dark_mark(&app)?;
  let done = if dark {
    mark.parent().map_or(Ok(()), std::fs::create_dir_all).and_then(|()| std::fs::write(&mark, ""))
  } else if mark.exists() {
    std::fs::remove_file(&mark)
  } else {
    Ok(())
  };
  done.map_err(|e| e.to_string())
}

/// A system notification on the computer. On Android the watcher sends them (MoodleWatch.kt).
#[tauri::command]
async fn notice(title: String, body: String) -> Result<(), String> {
  #[cfg(target_os = "linux")]
  return blocking(move || {
    // Desktops that read markup need these escaped; the others would show the codes.
    let markup = notify_rust::get_capabilities().map_err(|e| e.to_string())?.iter().any(|c| c == "body-markup");
    let body = if markup { body.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;") } else { body };
    // scripts/build-apps.sh installs the icon with the name of the program.
    let icon = std::env::current_exe().ok().and_then(|p| Some(p.file_name()?.to_string_lossy().into_owned())).unwrap_or_default();
    notify_rust::Notification::new().appname("Ace Taskboard").summary(&title).body(&body).icon(&icon).show().map(|_| ()).map_err(|e| e.to_string())
  })
  .await;
  #[cfg(not(target_os = "linux"))]
  {
    let _ = (title, body);
    Err("Este sistema no muestra avisos.".into())
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  // The page can't use these plugins itself (capabilities/default.json), only the commands above.
  let app = tauri::Builder::default();
  #[cfg(desktop)]
  let app = app.manage(dropped::Dropped::default()).on_window_event(dropped::watch);
  #[cfg(any(target_os = "linux", target_os = "android"))]
  let app = app.manage(Offered::default());
  app
    .plugin(tauri::plugin::Builder::<tauri::Wry>::new("stay").on_navigation(|_, url| is_ours(url)).build())
    .plugin(tauri_plugin_dialog::init())
    .plugin(tauri_plugin_fs::init())
    .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
    .invoke_handler(tauri::generate_handler![session_read, session_write, #[cfg(desktop)] back_open, #[cfg(desktop)] back_wait, #[cfg(desktop)] back_stop, moodle_connected, moodle_login, moodle_logout, moodle_rest, moodle_survey, moodle_submit, moodle_upload, moodle_upload_stop, outbox_list, outbox_add, outbox_remove, outbox_clear, outbox_open, #[cfg(desktop)] outbox_take, #[cfg(desktop)] outbox_dropped, #[cfg(desktop)] dropped_read, moodle_open, moodle_save, moodle_picture, moodle_forget_files, save_file, open_link, look, notice, #[cfg(any(target_os = "linux", target_os = "android"))] update_look, #[cfg(any(target_os = "linux", target_os = "android"))] update_get, #[cfg(any(target_os = "linux", target_os = "android"))] update_stop, #[cfg(target_os = "linux")] update_restart, #[cfg(desktop)] folders, #[cfg(desktop)] folders_pick, #[cfg(desktop)] folders_show, #[cfg(desktop)] folders_stop, #[cfg(all(portal, target_os = "linux"))] portal::portal_state, #[cfg(all(portal, target_os = "linux"))] portal::portal_campuses, #[cfg(all(portal, target_os = "linux"))] portal::portal_enter, #[cfg(all(portal, target_os = "linux"))] portal::portal_read, #[cfg(all(portal, target_os = "linux"))] portal::portal_leave])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      #[cfg(desktop)]
      if let Some(window) = app.get_webview_window("main") {
        // The same as in app/globals.css.
        let canvas = if dark_mark(app.handle()).is_ok_and(|m| m.exists()) { Color(20, 25, 23, 255) } else { Color(247, 246, 242, 255) };
        window.set_background_color(Some(canvas))?;
      }
      // The one that was just installed left its download behind.
      #[cfg(any(target_os = "linux", target_os = "android"))]
      if let Ok(dir) = updates(app.handle()) {
        std::thread::spawn(move || update::clean(&dir));
      }
      #[cfg(desktop)]
      if let Ok(place) = place(app.handle()) {
        // For as long as the app is open, the organizer leaves the folders to it.
        std::thread::spawn(move || {
          folders::remember_app(&place);
          std::mem::forget(folders::turn(&place, true));
        });
      }
      Ok(())
    })
    .run(context())
    .expect("error while building tauri application");
}

#[cfg(test)]
mod tests {
  #[test]
  fn the_window_only_shows_the_app() {
    let ours = |url: &str| super::is_ours(&tauri::Url::parse(url).unwrap());
    for ok in ["tauri://localhost/#/tasks", "http://tauri.localhost/", "https://tauri.localhost/index.html"] {
      assert!(ours(ok), "{ok}");
    }
    for no in ["file:///home/yo/Taller%201.pdf", "https://moodle.ulatina.edu.pa/", "https://tauri.localhost.example.com/", "http://127.0.0.1/", "data:text/html,hola"] {
      assert!(!ours(no), "{no}");
    }
  }

  #[test]
  fn only_web_links_open() {
    for ok in ["https://moodle.ulatina.edu.pa/mod/assign/view.php?id=1", "http://example.com"] {
      assert!(super::is_web(ok), "{ok}");
    }
    for no in ["file:///etc/passwd", "javascript:alert(1)", "mailto:a@b.c", "/home/ace", "https://", ""] {
      assert!(!super::is_web(no), "{no}");
    }
  }
}
