//! Project folders: creating, moving and copying them, the untitled projects folder,
//! the recent projects list, and the dialogs that choose folders and files. Paths a
//! dialog returns join the scope (scope.rs); everything else is checked against it.

use std::fs;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::DialogExt;

use crate::files::describe;
use crate::scope::Scope;

const RECENT_FILE: &str = "recent.txt";
const MAX_RECENT: usize = 20;

/// The folder for projects that haven't been saved under a name yet. They autosave
/// here so nothing is lost before the first Save.
pub fn untitled_folder(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = data_folder(app)?.join("untitled");
    fs::create_dir_all(&dir).map_err(|e| describe(&dir, "create", &e))?;
    Ok(dir)
}

fn data_folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map_err(|e| format!("Couldn't find the app's data folder: {e}."))
}

// ---- Folders --------------------------------------------------------------------

/// Copies a folder and everything in it; `to` must not exist.
pub fn copy_folder(from: &Path, to: &Path) -> Result<(), String> {
    if to.exists() {
        return Err(already_there(to));
    }
    copy_recursive(from, to).map_err(|e| describe(to, "save", &e))
}

fn copy_recursive(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_recursive(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

/// Moves a folder; `to` must not exist. Across drives, copies it and then removes
/// the original.
pub fn move_folder(from: &Path, to: &Path) -> Result<(), String> {
    if to.exists() {
        return Err(already_there(to));
    }
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent).map_err(|e| describe(parent, "create", &e))?;
    }
    if fs::rename(from, to).is_ok() {
        return Ok(());
    }
    copy_recursive(from, to).map_err(|e| {
        let _ = fs::remove_dir_all(to);
        describe(to, "save", &e)
    })?;
    fs::remove_dir_all(from).map_err(|e| describe(from, "remove", &e))
}

fn already_there(path: &Path) -> String {
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    format!("Couldn't save to {name}: a file or folder with that name is already there.")
}

/// Removes `path` if it is a project folder directly inside `folder`.
pub fn remove_project_in(folder: &Path, path: &Path) -> Result<(), String> {
    let inside = path.parent().and_then(|p| p.canonicalize().ok()) == folder.canonicalize().ok();
    if !inside || !path.join("takes.json").is_file() {
        return Err("Refused to remove a folder that isn't an untitled project.".into());
    }
    fs::remove_dir_all(path).map_err(|e| describe(path, "remove", &e))
}

#[tauri::command]
pub fn path_exists(scope: State<'_, Scope>, path: String) -> Result<bool, String> {
    Ok(scope.check(&path)?.exists())
}

#[tauri::command]
pub fn create_dir(scope: State<'_, Scope>, path: String) -> Result<(), String> {
    let path = scope.check(&path)?;
    fs::create_dir_all(path).map_err(|e| describe(path, "create", &e))
}

#[tauri::command]
pub fn move_dir(scope: State<'_, Scope>, from: String, to: String) -> Result<(), String> {
    move_folder(scope.check(&from)?, scope.check(&to)?)
}

#[tauri::command]
pub fn copy_dir(scope: State<'_, Scope>, from: String, to: String) -> Result<(), String> {
    copy_folder(scope.check(&from)?, scope.check(&to)?)
}

#[tauri::command]
pub fn untitled_dir(app: AppHandle) -> Result<String, String> {
    untitled_folder(&app).map(|dir| dir.to_string_lossy().into_owned())
}

/// Deletes an untitled project (after it was saved elsewhere, or thrown away).
#[tauri::command]
pub fn remove_untitled(app: AppHandle, path: String) -> Result<(), String> {
    remove_project_in(&untitled_folder(&app)?, Path::new(&path))
}

// ---- Recent projects ------------------------------------------------------------
//
// recent.txt in the app's data folder: the first line is the project open last
// (possibly untitled, possibly empty); then one line per named project, most
// recent first: opened-at (ms), kind, title and path, separated by tabs.

/// (opened at, kind, title, path)
pub type RecentEntry = (u64, String, String, String);

#[derive(Default, Debug, PartialEq)]
pub struct RecentList {
    pub last: Option<String>,
    pub projects: Vec<RecentEntry>,
}

fn clean(text: &str) -> String {
    text.replace(['\t', '\n', '\r'], " ")
}

pub fn parse_recent(text: &str) -> RecentList {
    let mut lines = text.lines();
    let last = lines
        .next()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .map(String::from);
    let projects = lines
        .filter_map(|line| {
            let mut parts = line.splitn(4, '\t');
            let at = parts.next()?.parse().ok()?;
            let kind = parts.next()?.to_owned();
            let title = parts.next()?.to_owned();
            let path = parts.next()?.to_owned();
            Some((at, kind, title, path))
        })
        .collect();
    RecentList { last, projects }
}

pub fn format_recent(list: &RecentList) -> String {
    let mut text = format!("{}\n", list.last.as_deref().map(clean).unwrap_or_default());
    for (at, kind, title, path) in &list.projects {
        text.push_str(&format!(
            "{at}\t{}\t{}\t{}\n",
            clean(kind),
            clean(title),
            clean(path)
        ));
    }
    text
}

fn read_recent(app: &AppHandle) -> RecentList {
    data_folder(app)
        .ok()
        .and_then(|dir| fs::read_to_string(dir.join(RECENT_FILE)).ok())
        .map(|text| parse_recent(&text))
        .unwrap_or_default()
}

fn write_recent(app: &AppHandle, list: &RecentList) -> Result<(), String> {
    let path = data_folder(app)?.join(RECENT_FILE);
    crate::files::write_atomic(&path, format_recent(list).as_bytes())
}

/// The recent projects' folders: they were chosen before, so they stay reachable.
pub fn allow_recent(app: &AppHandle, scope: &Scope) {
    let list = read_recent(app);
    for path in list.last.iter().chain(list.projects.iter().map(|p| &p.3)) {
        scope.allow(Path::new(path));
    }
}

/// The project open last, and named projects whose folders still hold a project.
#[tauri::command]
pub fn recent_projects(app: AppHandle) -> (Option<String>, Vec<RecentEntry>) {
    let list = read_recent(&app);
    let projects = list
        .projects
        .into_iter()
        .filter(|p| Path::new(&p.3).join("takes.json").is_file())
        .collect();
    (list.last, projects)
}

/// Marks a project (one the page may already use) as open now; a named one also
/// goes to the top of the list. `entry` is (title, kind, opened at).
#[tauri::command]
pub fn remember_project(
    app: AppHandle,
    scope: State<'_, Scope>,
    path: String,
    entry: Option<(String, String, u64)>,
) -> Result<(), String> {
    scope.check(&path)?;
    let mut list = read_recent(&app);
    list.last = Some(path.clone());
    if let Some((title, kind, at)) = entry {
        list.projects.retain(|p| p.3 != path);
        list.projects.insert(0, (at, kind, title, path));
        list.projects.truncate(MAX_RECENT);
    }
    write_recent(&app, &list)
}

#[tauri::command]
pub fn forget_project(app: AppHandle, path: String) -> Result<(), String> {
    let mut list = read_recent(&app);
    list.projects.retain(|p| p.3 != path);
    if list.last.as_deref() == Some(path.as_str()) {
        list.last = None;
    }
    write_recent(&app, &list)
}

// ---- Dialogs --------------------------------------------------------------------

fn dialog(app: &AppHandle, title: &str) -> tauri_plugin_dialog::FileDialogBuilder<tauri::Wry> {
    let mut builder = app.dialog().file().set_title(title);
    if let Some(window) = app.get_webview_window("main") {
        builder = builder.set_parent(&window);
    }
    builder
}

/// Runs a blocking dialog off the main thread; the chosen path joins the scope.
async fn choose(
    scope: &Scope,
    pick: impl FnOnce() -> Option<tauri_plugin_dialog::FilePath> + Send + 'static,
) -> Result<Option<String>, String> {
    let chosen = tauri::async_runtime::spawn_blocking(pick)
        .await
        .map_err(|e| format!("The dialog failed: {e}."))?;
    let Some(path) = chosen.and_then(|p| p.into_path().ok()) else {
        return Ok(None);
    };
    scope.allow(&path);
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// Asks for a project folder to open.
#[tauri::command]
pub async fn choose_project_folder(
    app: AppHandle,
    scope: State<'_, Scope>,
) -> Result<Option<String>, String> {
    let builder = dialog(&app, "Open a Takes project folder");
    choose(&scope, move || builder.blocking_pick_folder()).await
}

/// Asks for a Fountain file, or a single .takes script, to import as a new project.
#[tauri::command]
pub async fn choose_import_file(
    app: AppHandle,
    scope: State<'_, Scope>,
) -> Result<Option<String>, String> {
    let builder = dialog(&app, "Import a script")
        .add_filter("Scripts", &["fountain", "spmd", "txt", "fdx", "takes"])
        .add_filter("Fountain screenplay", &["fountain", "spmd", "txt"])
        .add_filter("Final Draft document", &["fdx"])
        .add_filter("Takes script", &["takes"]);
    choose(&scope, move || builder.blocking_pick_file()).await
}

/// Asks where to save a project: the folder it will become (it must not exist yet).
#[tauri::command]
pub async fn choose_project_location(
    app: AppHandle,
    scope: State<'_, Scope>,
    name: String,
) -> Result<Option<String>, String> {
    let builder = dialog(&app, "Save project").set_file_name(clean(&name));
    choose(&scope, move || builder.blocking_save_file()).await
}

/// Asks where to export a script: a PDF, Fountain or Final Draft file.
#[tauri::command]
pub async fn choose_export_file(
    app: AppHandle,
    scope: State<'_, Scope>,
    name: String,
    format: String,
) -> Result<Option<String>, String> {
    let (label, extension) = match format.as_str() {
        "pdf" => ("PDF document", "pdf"),
        "fountain" => ("Fountain screenplay", "fountain"),
        "fdx" => ("Final Draft document", "fdx"),
        _ => return Err(format!("Can't export as {format}.")),
    };
    let builder = dialog(&app, "Export")
        .set_file_name(format!("{}.{extension}", clean(&name)))
        .add_filter(label, &[extension]);
    choose(&scope, move || builder.blocking_save_file()).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("takes-projects-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn project(dir: &Path) {
        fs::create_dir_all(dir.join("episodes")).unwrap();
        fs::write(dir.join("takes.json"), "{}").unwrap();
        fs::write(dir.join("episodes").join("script.takes"), [1, 2, 3]).unwrap();
    }

    #[test]
    fn moves_and_copies_project_folders_but_never_over_another() {
        let dir = scratch("move");
        let from = dir.join("untitled").join("abc");
        project(&from);
        let to = dir.join("Documents").join("Low Tide");
        move_folder(&from, &to).unwrap();
        assert!(!from.exists());
        assert_eq!(
            fs::read(to.join("episodes").join("script.takes")).unwrap(),
            [1, 2, 3]
        );

        let copy = dir.join("Documents").join("Low Tide copy");
        copy_folder(&to, &copy).unwrap();
        assert!(to.join("takes.json").exists() && copy.join("takes.json").exists());
        assert!(
            copy_folder(&to, &copy)
                .unwrap_err()
                .contains("already there")
        );
        assert!(
            move_folder(&copy, &to)
                .unwrap_err()
                .contains("already there")
        );
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn removes_only_untitled_projects() {
        let dir = scratch("remove");
        let untitled = dir.join("untitled");
        let mine = untitled.join("abc");
        project(&mine);
        let elsewhere = dir.join("Low Tide");
        project(&elsewhere);
        let not_a_project = untitled.join("other");
        fs::create_dir_all(&not_a_project).unwrap();

        assert!(remove_project_in(&untitled, &elsewhere).is_err());
        assert!(remove_project_in(&untitled, &not_a_project).is_err());
        assert!(remove_project_in(&untitled, &untitled.join("..").join("Low Tide")).is_err());
        remove_project_in(&untitled, &mine).unwrap();
        assert!(!mine.exists() && elsewhere.exists() && not_a_project.exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn reads_back_the_recent_list() {
        let list = RecentList {
            last: Some("C:\\Untitled\\abc".into()),
            projects: vec![
                (
                    1,
                    "series".into(),
                    "Low\tTide".into(),
                    "D:\\Пилот\\Low Tide".into(),
                ),
                (
                    2,
                    "script".into(),
                    "Harbour".into(),
                    "/home/a/Harbour".into(),
                ),
            ],
        };
        let back = parse_recent(&format_recent(&list));
        assert_eq!(back.last, list.last);
        assert_eq!(back.projects[0].2, "Low Tide");
        assert_eq!(back.projects[0].3, "D:\\Пилот\\Low Tide");
        assert_eq!(back.projects[1], list.projects[1]);
        assert_eq!(parse_recent(""), RecentList::default());
        assert_eq!(parse_recent("\nnot a line\n").projects, vec![]);
    }
}
