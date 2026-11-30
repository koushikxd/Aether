//! Spike only: see tests/ops.rs. Proves git2 covers the git CLI calls Aether's sync makes.

/// Hands Android's system CA certificates to libgit2's OpenSSL.
///
/// openssl-probe only knows Termux's CA path on Android, and Android names its
/// CA files by the old subject hash OpenSSL's directory lookup no longer uses,
/// so without this every HTTPS fetch fails certificate validation.
#[cfg(target_os = "android")]
pub fn load_android_cas() -> Result<usize, String> {
    use foreign_types::ForeignType;
    // Android 14+ ships updatable CAs in the conscrypt APEX; older releases use /system.
    let dirs = ["/apex/com.android.conscrypt/cacerts", "/system/etc/security/cacerts"];
    let dir = dirs
        .iter()
        .find(|d| std::path::Path::new(d).is_dir())
        .ok_or("No system CA directory found")?;
    // git_libgit2_init creates the SSL_CTX the certs go into; adding before it segfaults.
    libgit2_sys::init();
    let mut added = 0;
    for entry in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
        let pem = std::fs::read(entry.map_err(|e| e.to_string())?.path())
            .map_err(|e| e.to_string())?;
        let Ok(cert) = openssl::x509::X509::from_pem(&pem) else { continue };
        // libgit2 adds the cert to its X509_STORE, which takes its own reference.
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
