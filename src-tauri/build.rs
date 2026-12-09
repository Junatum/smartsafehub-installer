fn main() {
    println!("cargo:rerun-if-changed=windows-app-manifest.xml");
    println!("cargo:rerun-if-changed=../scripts/prepare-openssh.mjs");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        assert_eq!(std::env::var("CARGO_CFG_TARGET_ARCH").as_deref(), Ok("x86_64"), "Embedded OpenSSH supports Windows x64 only");
        let status = std::process::Command::new("node")
            .arg("../scripts/prepare-openssh.mjs")
            .arg(std::env::var_os("OUT_DIR").expect("Cargo OUT_DIR"))
            .status().expect("Node.js 24 is required to prepare the embedded OpenSSH client");
        assert!(status.success(), "Failed to prepare verified OpenSSH client");
    }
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
