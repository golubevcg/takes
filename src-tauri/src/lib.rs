//! Takes desktop shell.
//!
//! The Rust side owns the file system: project folders, atomic autosave, the
//! untitled projects folder, recent projects, and which folders the page may use.

mod files;
mod menu;
mod projects;
mod scope;

use tauri::Manager;

/// Builds and runs the Tauri application.
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(scope::Scope::default())
        .setup(|app| {
            let handle = app.handle();
            let scope = app.state::<scope::Scope>();
            scope.allow(&projects::untitled_folder(handle)?);
            projects::allow_recent(handle, &scope);
            if cfg!(target_os = "macos") {
                app.set_menu(menu::build(handle)?)?;
            }
            Ok(())
        })
        .on_menu_event(|app, event| menu::chosen(app, event.id().as_ref()))
        .invoke_handler(tauri::generate_handler![
            files::read_text_file,
            files::write_text_file,
            files::read_file_bytes,
            files::write_file_bytes,
            projects::path_exists,
            projects::create_dir,
            projects::move_dir,
            projects::copy_dir,
            projects::untitled_dir,
            projects::remove_untitled,
            projects::recent_projects,
            projects::remember_project,
            projects::forget_project,
            projects::choose_project_folder,
            projects::choose_import_file,
            projects::choose_project_location,
            projects::choose_export_file
        ])
        .run(tauri::generate_context!())
        .expect("error while running Takes");
}
