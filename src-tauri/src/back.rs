// Coming back from the browser after signing in with Google, which doesn't allow it inside an app's
// window. While someone is signing in, and only then, this computer listens to itself on one of two
// ports. What arrives is a code that is worth nothing without what the app kept (lib/account/google.ts).

use std::io::{ErrorKind, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, Instant};

/// Both are written down in Supabase, which sends nobody anywhere else (docs/guide.md).
const PORTS: [u16; 2] = [47213, 47214];
const LOOK: Duration = Duration::from_millis(100);
/// Far more than the browser sends.
const MOST: usize = 16 * 1024;

static TURN: AtomicU32 = AtomicU32::new(0);
static DOOR: Mutex<Option<TcpListener>> = Mutex::new(None);

/// Starts listening, and says where. Whoever was being waited for before isn't any more.
pub fn open() -> Result<u16, String> {
    stop();
    let door = PORTS
        .iter()
        .find_map(|port| TcpListener::bind((Ipv4Addr::LOCALHOST, *port)).ok())
        .ok_or("Otro programa está usando lo que hace falta para volver del navegador. Reinicia el equipo y prueba otra vez.")?;
    door.set_nonblocking(true).map_err(|e| e.to_string())?;
    let port = door.local_addr().map_err(|e| e.to_string())?.port();
    *DOOR.lock().unwrap() = Some(door);
    Ok(port)
}

pub fn stop() {
    TURN.fetch_add(1, Ordering::SeqCst);
    DOOR.lock().unwrap().take();
}

/// What the browser brought back. None if they gave up, or it took too long. `trip` is in the address,
/// so that nothing else that calls here is taken for it.
pub fn wait(trip: &str, limit: Duration) -> Result<Option<String>, String> {
    let turn = TURN.load(Ordering::SeqCst);
    let door = DOOR.lock().unwrap().take().ok_or("No se estaba esperando a nadie.")?;
    let until = Instant::now() + limit;
    while Instant::now() < until && TURN.load(Ordering::SeqCst) == turn {
        match door.accept() {
            Ok((stream, _)) => {
                if let Some(found) = hear(stream, trip) {
                    return Ok(Some(found));
                }
            }
            Err(e) if e.kind() == ErrorKind::WouldBlock => std::thread::sleep(LOOK),
            Err(e) => return Err(e.to_string()),
        }
    }
    Ok(None)
}

fn hear(mut stream: TcpStream, trip: &str) -> Option<String> {
    let patience = Some(Duration::from_secs(2));
    stream.set_nonblocking(false).ok()?;
    stream.set_read_timeout(patience).ok()?;
    stream.set_write_timeout(patience).ok()?;
    let mut asked = Vec::new();
    let mut part = [0; 2048];
    while !asked.windows(4).any(|w| w == b"\r\n\r\n") && asked.len() < MOST {
        match stream.read(&mut part) {
            Ok(0) | Err(_) => break,
            Ok(n) => asked.extend_from_slice(&part[..n]),
        }
    }
    let found = brought(&String::from_utf8_lossy(&asked), trip);
    let (status, page) = if found.is_some() { ("200 OK", PAGE) } else { ("404 Not Found", "") };
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\nConnection: close\r\n\r\n{page}",
        page.len()
    );
    found
}

fn brought(asked: &str, trip: &str) -> Option<String> {
    let address = asked.strip_prefix("GET ")?.split(' ').next()?;
    let (path, query) = address.split_once('?')?;
    (!trip.is_empty() && path.strip_prefix("/entrar/")? == trip).then(|| query.to_string())
}

const PAGE: &str = r#"<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Ace Taskboard</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#153626;color:#fff;font:16px/1.5 system-ui,sans-serif;text-align:center}h1{margin:0 0 6px;font-size:28px;letter-spacing:-.02em}p{margin:0;opacity:.8}</style><main><h1>Vuelve a Ace Taskboard</h1><p>Ya puedes cerrar esta página.</p><p lang="en">Go back to Ace Taskboard. You can close this page.</p></main></html>"#;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_trip_that_left_comes_back() {
        assert_eq!(brought("GET /entrar/abc?code=1 HTTP/1.1\r\n", "abc").as_deref(), Some("code=1"));
        for no in ["GET /entrar/otro?code=1 HTTP/1.1", "GET /entrar/abc HTTP/1.1", "GET /entrar/abc/x?code=1 HTTP/1.1", "POST /entrar/abc?code=1 HTTP/1.1", "GET /?code=1 HTTP/1.1", ""] {
            assert_eq!(brought(no, "abc"), None, "{no}");
        }
        assert_eq!(brought("GET /entrar/?code=1 HTTP/1.1", ""), None);
    }

    fn ask(port: u16, address: &str) -> String {
        let mut s = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        write!(s, "GET {address} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").unwrap();
        let mut said = String::new();
        let _ = s.read_to_string(&mut said);
        said
    }

    #[test]
    fn waits_answers_and_closes() {
        let port = open().unwrap();
        assert!(PORTS.contains(&port));
        let waiting = std::thread::spawn(|| wait("abc", Duration::from_secs(10)));
        assert!(ask(port, "/favicon.ico").starts_with("HTTP/1.1 404"));
        let page = ask(port, "/entrar/abc?code=xyz");
        assert!(page.starts_with("HTTP/1.1 200") && page.contains("Vuelve a Ace Taskboard") && !page.contains("xyz"));
        assert_eq!(waiting.join().unwrap().unwrap().as_deref(), Some("code=xyz"));
        assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_err(), "nobody listens afterwards");
        // Giving up, and too long.
        open().unwrap();
        let waiting = std::thread::spawn(|| wait("abc", Duration::from_secs(10)));
        std::thread::sleep(Duration::from_millis(250));
        stop();
        assert_eq!(waiting.join().unwrap(), Ok(None));
        open().unwrap();
        assert_eq!(wait("abc", Duration::from_millis(150)), Ok(None));
        assert!(wait("abc", Duration::from_millis(10)).is_err());
    }
}
