fn main() {
    println!("cargo:rerun-if-changed=windows-app-manifest.xml");
    // Release EXE requests elevation before the GUI or network backend starts.
    // Keep localhost dev mode and debug tests unelevated by default.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && std::env::var("PROFILE").as_deref() == Ok("release")
    {
        let attrs = tauri_build::Attributes::new().windows_attributes(
            tauri_build::WindowsAttributes::new()
                .app_manifest(include_str!("windows-app-manifest.xml")),
        );
        tauri_build::try_build(attrs).expect("failed to build installer manifest");
    } else {
        tauri_build::build();
    }
}
