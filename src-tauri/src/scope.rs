//! Which folders the page may read and write: the untitled projects folder, and the
//! folders and files the writer chose in a dialog (now, or for a recent project).
//! Every file command checks its paths here, so even a page running something it
//! shouldn't could not reach the rest of the disk.

use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

#[derive(Default)]
pub struct Scope {
    roots: Mutex<Vec<PathBuf>>,
}

/// An absolute path without `..`, with its existing part resolved (symlinks, case,
/// `\\?\` prefixes), so paths compare reliably. None if it can't be resolved.
pub fn resolve(path: &Path) -> Option<PathBuf> {
    if !path.is_absolute() || path.components().any(|c| matches!(c, Component::ParentDir)) {
        return None;
    }
    let mut existing = path;
    let mut rest = Vec::new();
    loop {
        if let Ok(real) = existing.canonicalize() {
            let mut resolved = real;
            for part in rest.iter().rev() {
                resolved.push(part);
            }
            return Some(resolved);
        }
        rest.push(existing.file_name()?.to_owned());
        existing = existing.parent()?;
    }
}

impl Scope {
    /// Lets the page use `path` and everything inside it.
    pub fn allow(&self, path: &Path) {
        if let Some(resolved) = resolve(path) {
            let mut roots = self.roots.lock().unwrap_or_else(|e| e.into_inner());
            if !roots.contains(&resolved) {
                roots.push(resolved);
            }
        }
    }

    pub fn permits(&self, path: &Path) -> bool {
        let Some(resolved) = resolve(path) else {
            return false;
        };
        let roots = self.roots.lock().unwrap_or_else(|e| e.into_inner());
        roots.iter().any(|root| resolved.starts_with(root))
    }

    /// The path, if the page may use it; else a message naming it.
    pub fn check<'a>(&self, path: &'a str) -> Result<&'a Path, String> {
        let p = Path::new(path);
        if self.permits(p) {
            Ok(p)
        } else {
            let name = p
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| path.to_owned());
            Err(format!(
                "Takes can't use {name}: it is outside the folders you opened."
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("takes-scope-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn permits_only_what_was_allowed() {
        let dir = scratch("roots");
        let project = dir.join("Low Tide");
        fs::create_dir_all(project.join("episodes")).unwrap();
        let scope = Scope::default();
        assert!(!scope.permits(&project.join("takes.json")));
        scope.allow(&project);
        assert!(scope.permits(&project.join("takes.json")));
        assert!(scope.permits(&project.join("episodes").join("new").join("101.takes")));
        assert!(!scope.permits(&dir.join("Low Tide 2").join("takes.json")));
        assert!(!scope.permits(&dir.join("secrets.txt")));
        // No climbing out, and no relative paths.
        assert!(!scope.permits(&project.join("..").join("secrets.txt")));
        assert!(!scope.permits(Path::new("takes.json")));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn a_new_folder_stays_allowed_once_it_exists() {
        let dir = scratch("new");
        let scope = Scope::default();
        let chosen = dir.join("Harbour");
        scope.allow(&chosen);
        assert!(scope.permits(&chosen.join("takes.json")));
        fs::create_dir_all(&chosen).unwrap();
        assert!(scope.permits(&chosen.join("takes.json")));
        assert!(scope.check(dir.join("Other").to_str().unwrap()).is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}
