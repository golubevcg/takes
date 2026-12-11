//! The macOS menu bar: the app's commands where Mac users look for them.
//!
//! The page does the work. Choosing an item sends its id to the page (`src/app/menu.ts`), which
//! runs the same code as the item's shortcut. The page also sees every shortcut before the menu
//! does, so nothing runs twice. Other systems have no menu bar: their shortcuts and buttons do.

use tauri::menu::{AboutMetadata, Menu, MenuItem, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Manager, Wry};

const DOCS: &str = "https://golubevcg.github.io/takes/";

fn item(app: &AppHandle, id: &str, text: &str, keys: &str) -> tauri::Result<MenuItem<Wry>> {
    let builder = MenuItemBuilder::with_id(id, text);
    let builder = if keys.is_empty() {
        builder
    } else {
        builder.accelerator(keys)
    };
    builder.build(app)
}

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let takes = SubmenuBuilder::new(app, "Takes")
        .about(Some(AboutMetadata::default()))
        .separator()
        .item(&item(app, "preferences", "Preferences…", "CmdOrCtrl+,")?)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .item(&item(app, "quit", "Quit Takes", "CmdOrCtrl+Q")?)
        .build()?;

    let export = SubmenuBuilder::new(app, "Export")
        .item(&item(app, "export:pdf", "PDF…", "CmdOrCtrl+P")?)
        .item(&item(app, "export:fountain", "Fountain…", "")?)
        .item(&item(app, "export:fdx", "Final Draft…", "")?)
        .build()?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&item(app, "new-script", "New Script", "CmdOrCtrl+N")?)
        .item(&item(app, "new-series", "New Series", "")?)
        .item(&item(app, "open", "Open…", "CmdOrCtrl+O")?)
        .item(&item(app, "import", "Import Script…", "")?)
        .separator()
        .item(&item(app, "save", "Save", "CmdOrCtrl+S")?)
        .item(&item(app, "save-as", "Save As…", "CmdOrCtrl+Shift+S")?)
        .separator()
        .item(&export)
        .separator()
        .close_window()
        .build()?;

    // Undo and redo are the page's: the web view's own would bypass the script's history.
    let edit = SubmenuBuilder::new(app, "Edit")
        .item(&item(app, "undo", "Undo", "CmdOrCtrl+Z")?)
        .item(&item(app, "redo", "Redo", "CmdOrCtrl+Shift+Z")?)
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .separator()
        .item(&item(app, "find", "Find and Replace…", "CmdOrCtrl+F")?)
        .build()?;

    let view = SubmenuBuilder::new(app, "View")
        .item(&item(app, "sidebar", "Project Sidebar", "CmdOrCtrl+\\")?)
        .item(&item(app, "timeline", "Story Timeline", "CmdOrCtrl+T")?)
        .item(&item(app, "history", "History", "CmdOrCtrl+Shift+H")?)
        .separator()
        .item(&item(app, "focus-mode", "Focus Mode", "CmdOrCtrl+Shift+F")?)
        .separator()
        .item(&item(app, "zoom-in", "Zoom In", "CmdOrCtrl+=")?)
        .item(&item(app, "zoom-out", "Zoom Out", "CmdOrCtrl+-")?)
        .item(&item(app, "actual-size", "Actual Size", "CmdOrCtrl+0")?)
        .separator()
        .fullscreen()
        .build()?;

    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .build()?;
    let help = SubmenuBuilder::new(app, "Help")
        .item(&item(app, "help", "Takes Help", "")?)
        .build()?;

    Menu::with_items(app, &[&takes, &file, &edit, &view, &window, &help])
}

pub fn chosen(app: &AppHandle, id: &str) {
    match id {
        // Closing the window saves what's pending first; with no window left, the app quits.
        "quit" => {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.close();
            }
        }
        "help" => {
            let _ = std::process::Command::new("open").arg(DOCS).spawn();
        }
        _ => {
            let _ = app.emit("menu", id);
        }
    }
}
