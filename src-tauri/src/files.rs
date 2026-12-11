//! Reading and writing files: `.takes` documents (bytes), takes.json, plain-text
//! copies and imported Fountain files (text). Paths must be inside the scope
//! (scope.rs): the untitled folder or folders the writer chose.
//!
//! Writes are atomic: the new contents go to a temporary file in the same folder,
//! are flushed to disk, and then replace the original with a rename. A crash or
//! power cut mid-save leaves either the old file or the new one, never half of each.

use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use tauri::State;
use tauri::ipc::{InvokeBody, Request, Response};

use crate::scope::Scope;

/// Reads a UTF-8 text file. A byte order mark, if any, is removed.
pub fn read_text(path: &Path) -> Result<String, String> {
    let bytes = fs::read(path).map_err(|e| describe(path, "open", &e))?;
    let text = String::from_utf8(bytes)
        .map_err(|_| format!("{} is not a UTF-8 text file.", display_name(path)))?;
    Ok(text
        .strip_prefix('\u{feff}')
        .map(str::to_owned)
        .unwrap_or(text))
}

/// Reads a whole file.
pub fn read_bytes(path: &Path) -> Result<Vec<u8>, String> {
    fs::read(path).map_err(|e| describe(path, "open", &e))
}

/// Writes `contents` to `path` atomically.
pub fn write_text_atomic(path: &Path, contents: &str) -> Result<(), String> {
    write_atomic(path, contents.as_bytes())
}

/// Writes `contents` to `path` atomically, creating its folder if needed.
pub fn write_atomic(path: &Path, contents: &[u8]) -> Result<(), String> {
    let dir = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let temp = temp_path(path);
    let result = (|| -> std::io::Result<()> {
        fs::create_dir_all(dir)?;
        let mut file = File::create(&temp)?;
        file.write_all(contents)?;
        file.sync_all()?;
        drop(file);
        fs::rename(&temp, path)?;
        // Make the rename itself durable where the OS allows syncing a folder.
        if let Ok(d) = File::open(dir) {
            let _ = d.sync_all();
        }
        Ok(())
    })();
    if let Err(e) = result {
        let _ = fs::remove_file(&temp);
        return Err(describe(path, "save", &e));
    }
    Ok(())
}

/// A hidden temporary name next to the target, unique per process and call.
fn temp_path(path: &Path) -> PathBuf {
    use std::sync::atomic::{AtomicU32, Ordering};
    static COUNTER: AtomicU32 = AtomicU32::new(0);
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    let name = format!(".{}.{}-{}.tmp", display_name(path), std::process::id(), n);
    path.with_file_name(name)
}

fn display_name(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

/// A message a writer can act on, naming the file.
pub fn describe(path: &Path, action: &str, error: &std::io::Error) -> String {
    use std::io::ErrorKind;
    let name = display_name(path);
    match error.kind() {
        ErrorKind::NotFound => {
            format!("Couldn't {action} {name}: the file or folder doesn't exist.")
        }
        ErrorKind::PermissionDenied => {
            format!("Couldn't {action} {name}: permission denied.")
        }
        _ => format!("Couldn't {action} {name}: {error}."),
    }
}

/// Undoes `encodeURIComponent`: header values must be ASCII, paths need not be.
fn percent_decode(value: &str) -> Option<String> {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = value.get(i + 1..i + 3)?;
            out.push(u8::from_str_radix(hex, 16).ok()?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).ok()
}

#[tauri::command]
pub fn read_text_file(scope: State<'_, Scope>, path: String) -> Result<String, String> {
    read_text(scope.check(&path)?)
}

#[tauri::command]
pub fn write_text_file(
    scope: State<'_, Scope>,
    path: String,
    contents: String,
) -> Result<(), String> {
    write_text_atomic(scope.check(&path)?, &contents)
}

/// Returns the file's bytes as a raw response (no JSON encoding of large files).
#[tauri::command]
pub fn read_file_bytes(scope: State<'_, Scope>, path: String) -> Result<Response, String> {
    read_bytes(scope.check(&path)?).map(Response::new)
}

/// Writes the raw request body atomically to the path in the `path` header
/// (percent-encoded).
#[tauri::command]
pub fn write_file_bytes(scope: State<'_, Scope>, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected the file's contents as bytes.".into());
    };
    let path = request
        .headers()
        .get("path")
        .and_then(|v| v.to_str().ok())
        .and_then(percent_decode)
        .ok_or("Expected the file's path.")?;
    write_atomic(scope.check(&path)?, bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("takes-files-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn writes_and_reads_back() {
        let dir = scratch("roundtrip");
        let path = dir.join("Pilot.fountain");
        write_text_atomic(&path, "INT. HOUSE - DAY\n\nMaya waits.\n").unwrap();
        assert_eq!(
            read_text(&path).unwrap(),
            "INT. HOUSE - DAY\n\nMaya waits.\n"
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn replaces_an_existing_file_and_leaves_no_temp_files() {
        let dir = scratch("replace");
        let path = dir.join("Pilot.fountain");
        fs::write(&path, "old").unwrap();
        write_text_atomic(&path, "new — with “quotes”").unwrap();
        assert_eq!(read_text(&path).unwrap(), "new — with “quotes”");
        let names: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(names, vec![std::ffi::OsString::from("Pilot.fountain")]);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn strips_a_byte_order_mark() {
        let dir = scratch("bom");
        let path = dir.join("bom.fountain");
        fs::write(&path, "\u{feff}Title: Low Tide\n").unwrap();
        assert_eq!(read_text(&path).unwrap(), "Title: Low Tide\n");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn writes_and_reads_bytes() {
        let dir = scratch("bytes");
        let path = dir.join("Pilot.takes");
        let bytes: Vec<u8> = (0..=255).cycle().take(100_000).collect();
        write_atomic(&path, &bytes).unwrap();
        assert_eq!(read_bytes(&path).unwrap(), bytes);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn decodes_percent_encoded_paths() {
        assert_eq!(
            percent_decode("C%3A%5CScripts%5C%D0%9F%D0%B8%D0%BB%D0%BE%D1%82.takes").as_deref(),
            Some("C:\\Scripts\\Пилот.takes")
        );
        assert_eq!(percent_decode("bad%zz"), None);
        assert_eq!(percent_decode("cut%4"), None);
    }

    #[test]
    fn explains_failures_with_the_file_name() {
        let dir = scratch("missing");
        let missing = dir.join("nope.fountain");
        let error = read_text(&missing).unwrap_err();
        assert!(error.contains("nope.fountain"), "{error}");
        // A missing folder is created; a file in the way of one is not replaced.
        write_text_atomic(&dir.join("new-folder").join("a.fountain"), "x").unwrap();
        fs::write(dir.join("taken"), "x").unwrap();
        let error = write_text_atomic(&dir.join("taken").join("b.fountain"), "x").unwrap_err();
        assert!(error.contains("b.fountain"), "{error}");
        fs::write(dir.join("binary.fountain"), [0xff, 0xfe, 0x00]).unwrap();
        let error = read_text(&dir.join("binary.fountain")).unwrap_err();
        assert!(error.contains("not a UTF-8"), "{error}");
        fs::remove_dir_all(dir).unwrap();
    }
}
