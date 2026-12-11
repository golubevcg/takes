fn main() {
    // tauri-build embeds the Windows icon (icons/icon.ico) in the app, but asks to be
    // run again only when the config or capabilities change: a new icon would be
    // left out of an existing build.
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
