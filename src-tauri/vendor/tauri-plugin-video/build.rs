const COMMANDS: &[&str] = &[
    "native_diagnostics",
    "native_open",
    "native_control",
    "native_layout",
    "native_stats",
    "native_close",
    "native_surface_order",
];

#[cfg(not(target_os = "macos"))]
fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}

#[cfg(target_os = "macos")]
fn link_libmpv() {
    let mut candidates = vec![
        "/opt/homebrew/opt/mpv/lib".to_string(),
        "/opt/homebrew/lib".to_string(),
        "/usr/local/opt/mpv/lib".to_string(),
        "/usr/local/lib".to_string(),
    ];
    if let Ok(prefix) = std::env::var("HOMEBREW_PREFIX") {
        candidates.insert(0, format!("{prefix}/opt/mpv/lib"));
        candidates.insert(1, format!("{prefix}/lib"));
    }
    for dir in candidates {
        if std::path::Path::new(&dir).join("libmpv.dylib").exists() {
            println!("cargo:rustc-link-search=native={dir}");
            return;
        }
    }
    println!("cargo:warning=libmpv.dylib non trovata nelle cartelle Homebrew note");
}

#[cfg(target_os = "macos")]
fn main() {
    link_libmpv();
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .build();
}
