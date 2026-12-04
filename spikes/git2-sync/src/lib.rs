#[cfg(target_os = "android")]
pub fn load_android_cas() -> Result<usize, String> {
    use foreign_types::ForeignType;
    let dirs = [
        "/apex/com.android.conscrypt/cacerts",
        "/system/etc/security/cacerts",
    ];
    let dir = dirs
        .iter()
        .find(|d| std::path::Path::new(d).is_dir())
        .ok_or("No system CA directory found")?;
    libgit2_sys::init();
    let mut added = 0;
    for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
        let pem =
            std::fs::read(entry.map_err(|e| e.to_string())?.path()).map_err(|e| e.to_string())?;
        let Ok(cert) = openssl::x509::X509::from_pem(&pem) else {
            continue;
        };
        let rc = unsafe {
            libgit2_sys::git_libgit2_opts(
                libgit2_sys::GIT_OPT_ADD_SSL_X509_CERT as std::ffi::c_int,
                cert.as_ptr(),
            )
        };
        if rc != 0 {
            return Err(format!("git_libgit2_opts failed: {rc}"));
        }
        added += 1;
    }
    Ok(added)
}
