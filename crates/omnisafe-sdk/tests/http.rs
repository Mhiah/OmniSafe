//! The real HTTP transport, against a small server on this computer: what is
//! asked again, what is not, and that giving up is an error.

use omnisafe_sdk::{Client, Error, HttpTransport, Transport};
use std::{
    io::{Read, Write},
    net::TcpListener,
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};

/// Serves one answer per connection, in order; `None` hangs up instead.
/// Returns its address and the requests it saw.
fn server(answers: Vec<Option<(u16, &'static str)>>) -> (String, Arc<Mutex<Vec<String>>>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", l.local_addr().unwrap());
    let seen = Arc::new(Mutex::new(vec![]));
    let log = seen.clone();
    thread::spawn(move || {
        for a in answers {
            let Ok((mut s, _)) = l.accept() else { return };
            s.set_read_timeout(Some(Duration::from_millis(200))).unwrap();
            let (mut text, mut buf) = (String::new(), [0; 4096]);
            while let Ok(n) = s.read(&mut buf) {
                text += &String::from_utf8_lossy(&buf[..n]);
                if n == 0 || (text.contains("\r\n\r\n") && (text.starts_with("GET") || text.ends_with('}'))) {
                    break;
                }
            }
            log.lock().unwrap().push(text);
            if let Some((status, body)) = a {
                let _ = write!(s, "HTTP/1.1 {status} X\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len());
            }
        }
    });
    (url, seen)
}
fn http() -> HttpTransport {
    HttpTransport::with_pause(Duration::from_millis(1))
}

#[test]
fn a_dropped_connection_or_a_busy_server_is_asked_again() {
    let (url, seen) = server(vec![None, Some((503, "busy")), Some((429, "slow down")), Some((200, "hello"))]);
    let r = http().get(&url).unwrap();
    assert_eq!((r.status, r.body.as_str()), (200, "hello"));
    assert_eq!(seen.lock().unwrap().len(), 4);
}

#[test]
fn it_gives_up_after_four_tries_with_the_reason() {
    let (url, seen) = server(vec![Some((500, "")); 6]);
    let e = http().get(&url).unwrap_err();
    assert!(matches!(&e, Error::Network { reason, .. } if reason == "HTTP 500"), "{e}");
    assert_eq!(seen.lock().unwrap().len(), 4);
}

#[test]
fn an_answer_is_final_even_when_it_is_no() {
    let (url, seen) = server(vec![Some((404, "{}")), Some((200, "{}"))]);
    assert_eq!(http().get(&url).unwrap().status, 404);
    assert_eq!(seen.lock().unwrap().len(), 1);
}

#[test]
fn a_question_is_posted_as_json_and_says_nothing_about_the_user() {
    let (url, seen) = server(vec![Some((200, "{}"))]);
    http().post(&url, r#"{"method":"x"}"#).unwrap();
    let request = seen.lock().unwrap()[0].to_lowercase();
    assert!(request.starts_with("post / http/1.1") && request.contains("content-type: application/json") && request.ends_with(r#"{"method":"x"}"#));
    assert!(request.contains("user-agent: omnisafe-sdk\r\n"));
}

#[test]
fn a_missing_file_is_an_error() {
    let (url, _) = server(vec![Some((404, "404: Not Found")), Some((200, "text"))]);
    let client = Client::new(http());
    assert!(client.file(&url).unwrap_err().to_string().contains("HTTP 404"));
    assert_eq!(client.file(&url).unwrap(), "text");
}
