//! Updating the installed app: reads the newest GitHub release's `version.json`, and on
//! request downloads that release's Windows installer, checks its SHA-256 and runs it.
//! Then the app restarts as the new version; ticket terminals keep running because they
//! live in the terminal daemon (ptyd.rs).
//!
//! Every download URL is built here from the version number. The manifest's own URLs are
//! ignored, so it can never point the app at another host. The checksum catches a damaged
//! or mismatched download; trust in the release itself is trust in the GitHub repository.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::process::Command;

const REPO_URL: &str = "https://github.com/luisenriquecgongora/ultravision";

#[derive(Debug, Deserialize)]
struct Manifest {
    version: String,
    windows_x64: Option<Installer>,
}

#[derive(Debug, Deserialize)]
struct Installer {
    sha256: String,
}

#[derive(Debug, Serialize, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub current: String,
    pub latest: String,
    /// `latest` is newer than the running app.
    pub available: bool,
    /// This copy can update itself. Otherwise the UI links to the release page.
    pub can_install: bool,
    pub release_page: String,
}

/// "1.2.3" as numbers. Anything else is refused, because the version becomes part of a URL.
fn parse_version(v: &str) -> Option<[u32; 3]> {
    let parts: Vec<&str> = v.split('.').collect();
    let [a, b, c] = parts.as_slice() else { return None };
    let num = |s: &str| if s.bytes().all(|b| b.is_ascii_digit()) { s.parse().ok() } else { None };
    Some([num(a)?, num(b)?, num(c)?])
}

fn describe(manifest: &Manifest, current: &str, self_installing: bool) -> Result<UpdateInfo, String> {
    let latest = parse_version(&manifest.version).ok_or("the latest release has an unreadable version")?;
    let running = parse_version(current).ok_or("this app has an unreadable version")?;
    let [a, b, c] = latest;
    let version = format!("{a}.{b}.{c}");
    Ok(UpdateInfo {
        current: current.to_string(),
        available: latest > running,
        can_install: self_installing && manifest.windows_x64.is_some(),
        release_page: format!("{REPO_URL}/releases/tag/v{version}"),
        latest: version,
    })
}

fn installer_url(version: &str) -> String {
    format!("{REPO_URL}/releases/download/v{version}/UltraVision-v{version}-windows-x64-setup.exe")
}

fn matches_checksum(bytes: &[u8], expected: &str) -> bool {
    format!("{:x}", Sha256::digest(bytes)).eq_ignore_ascii_case(expected.trim())
}

/// Only a copy the installer put there can be replaced by it; a dev build or a loose exe
/// would stay old while the installer updated another folder.
fn installed_by_installer(exe: &Path) -> bool {
    cfg!(target_os = "windows") && exe.parent().is_some_and(|d| d.join("uninstall.exe").is_file())
}

/// curl ships with Windows 10+ and macOS, so the app needs no HTTP library of its own.
fn curl() -> Command {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
        let mut cmd = Command::new(Path::new(&root).join("System32").join("curl.exe"));
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        cmd
    }
    #[cfg(not(target_os = "windows"))]
    Command::new("curl")
}

/// HTTPS only, redirects included. `-q` keeps the user's curl config out of it.
fn fetch(url: &str, max_seconds: u32, max_bytes: u32) -> Result<Vec<u8>, String> {
    let out = curl()
        .args(["-q", "-fsSL", "--proto", "=https", "--proto-redir", "=https", "--connect-timeout", "10", "-A", "UltraVision"])
        .args(["--max-time", &max_seconds.to_string(), "--max-filesize", &max_bytes.to_string(), url])
        .output()
        .map_err(|e| format!("could not start curl: {e}"))?;
    if !out.status.success() {
        return Err(format!("download failed: {}", String::from_utf8_lossy(&out.stderr).trim()));
    }
    Ok(out.stdout)
}

/// Fails for a while after a release is tagged, until its installers are uploaded.
fn latest_manifest() -> Result<Manifest, String> {
    let bytes = fetch(&format!("{REPO_URL}/releases/latest/download/version.json"), 20, 1_000_000)?;
    serde_json::from_slice(&bytes).map_err(|e| format!("unreadable version.json: {e}"))
}

fn info_for(manifest: &Manifest) -> Result<UpdateInfo, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    describe(manifest, env!("CARGO_PKG_VERSION"), installed_by_installer(&exe))
}

pub fn check() -> Result<UpdateInfo, String> {
    info_for(&latest_manifest()?)
}

/// Downloads and verifies the newest installer. Nothing is written unless the checksum matches.
pub fn download() -> Result<PathBuf, String> {
    let manifest = latest_manifest()?;
    let info = info_for(&manifest)?;
    if !info.available {
        return Err("UltraVision is already up to date".into());
    }
    let installer = manifest.windows_x64.filter(|_| info.can_install).ok_or("this copy cannot update itself; use the release page")?;
    let bytes = fetch(&installer_url(&info.latest), 600, 200_000_000)?;
    if !matches_checksum(&bytes, &installer.sha256) {
        return Err("the downloaded installer does not match its checksum, so it was not used".into());
    }
    let dir = std::env::temp_dir().join(format!("ultravision-update-{}", uuid::Uuid::new_v4().simple()));
    std::fs::create_dir(&dir).map_err(|e| e.to_string())?;
    let path = dir.join(format!("UltraVision-v{}-setup.exe", info.latest));
    std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    Ok(path)
}

/// Where the running program waits while the installer writes the new one.
fn old_exe(exe: &Path) -> PathBuf {
    exe.with_extension("old.exe")
}

/// Moves the program aside, runs `install`, and moves it back unless a new program is there
/// afterwards. The installer refuses to run while any process holds the program file, and
/// antivirus software can hold it for minutes, so the file must not be there at all. Windows
/// allows renaming a program that is running.
fn replace_program(exe: &Path, install: impl FnOnce() -> Result<(), String>) -> Result<(), String> {
    let old = old_exe(exe);
    let _ = std::fs::remove_file(&old);
    std::fs::rename(exe, &old).map_err(|e| format!("could not move the old version aside: {e}"))?;
    let result = install().and_then(|()| if exe.is_file() { Ok(()) } else { Err("the installer did not write the new version".into()) });
    if result.is_err() {
        let _ = std::fs::remove_file(exe);
        std::fs::rename(&old, exe).map_err(|e| format!("could not put the old version back from {}: {e}", old.display()))?;
    }
    result
}

/// Runs the installer to its end while the app stays open, so a failure can be shown in the app.
/// /P shows only a progress bar, /UPDATE keeps shortcuts as they are.
pub fn install(installer: &Path) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let result = replace_program(&exe, || {
        let status = Command::new(installer).args(["/P", "/UPDATE"]).status().map_err(|e| format!("could not start the installer: {e}"))?;
        if status.success() { Ok(()) } else { Err(format!("the installer stopped ({status}); the old version is still in place")) }
    });
    if let Some(dir) = installer.parent() {
        let _ = std::fs::remove_dir_all(dir); // made by download()
    }
    result
}

/// Deletes the previous version after an update. It fails while that version still closes; the next start tries again.
pub fn remove_old_version() {
    if let Ok(exe) = std::env::current_exe() {
        if installed_by_installer(&exe) {
            let _ = std::fs::remove_file(old_exe(&exe));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest(version: &str, windows: bool) -> Manifest {
        Manifest { version: version.into(), windows_x64: windows.then(|| Installer { sha256: "00".into() }) }
    }

    #[test]
    fn newer_versions_compare_as_numbers() {
        let newer = |latest: &str| describe(&manifest(latest, true), "0.24.0", true).unwrap().available;
        assert!(newer("0.24.1"));
        assert!(newer("0.100.0"));
        assert!(newer("1.0.0"));
        assert!(!newer("0.24.0"));
        assert!(!newer("0.9.9"));
    }

    #[test]
    fn versions_that_could_change_the_url_are_refused() {
        for bad in ["", "1.2", "1.2.3.4", "v1.2.3", "1.2.3-rc1", "1.2.+3", "1..3", "../../x", "1.2.3/../9"] {
            assert!(describe(&manifest(bad, true), "0.24.0", true).is_err(), "{bad}");
        }
    }

    #[test]
    fn only_an_installed_windows_copy_installs_itself() {
        assert!(describe(&manifest("1.0.0", true), "0.24.0", true).unwrap().can_install);
        assert!(!describe(&manifest("1.0.0", true), "0.24.0", false).unwrap().can_install);
        assert!(!describe(&manifest("1.0.0", false), "0.24.0", true).unwrap().can_install);
        assert!(!installed_by_installer(&std::env::current_exe().unwrap()), "a cargo build is not an installed copy");
    }

    #[test]
    fn a_failed_install_puts_the_old_program_back() {
        let dir = std::env::temp_dir().join(format!("ultravision-replace-{}", uuid::Uuid::new_v4().simple()));
        std::fs::create_dir(&dir).unwrap();
        let exe = dir.join("app.exe");
        let read = || std::fs::read_to_string(&exe).unwrap();
        std::fs::write(&exe, "old").unwrap();

        assert!(replace_program(&exe, || Err("aborted".into())).is_err());
        assert_eq!(read(), "old");
        assert!(replace_program(&exe, || Ok(())).is_err(), "nothing was written");
        assert_eq!(read(), "old");
        let half = replace_program(&exe, || { std::fs::write(&exe, "half").unwrap(); Err("disk full".into()) });
        assert!(half.is_err());
        assert_eq!(read(), "old");

        let good = replace_program(&exe, || {
            assert!(!exe.exists(), "the installer must not find the program file");
            std::fs::write(&exe, "new").map_err(|e| e.to_string())
        });
        assert_eq!(good, Ok(()));
        assert_eq!(read(), "new");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn checksum_must_match() {
        let abc = "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD";
        assert!(matches_checksum(b"abc", abc));
        assert!(!matches_checksum(b"abd", abc));
        assert!(!matches_checksum(b"abc", ""));
    }

    #[test]
    fn reads_the_manifest_the_release_script_writes() {
        let text = r#"{"product":"UltraVision","version":"0.24.0","windows_x64":{"file":"x.exe","size_bytes":1,"sha256":"ab","url":"https://elsewhere.example/x.exe"}}"#;
        let m: Manifest = serde_json::from_str(text).unwrap();
        assert_eq!(m.version, "0.24.0");
        assert_eq!(installer_url(&m.version), "https://github.com/luisenriquecgongora/ultravision/releases/download/v0.24.0/UltraVision-v0.24.0-windows-x64-setup.exe");
    }

    /// Reads the real release: `cargo test -- --ignored live_release`.
    #[test]
    #[ignore = "needs the network"]
    fn live_release_installer_matches_its_checksum() {
        let m = latest_manifest().unwrap();
        let bytes = fetch(&installer_url(&m.version), 600, 200_000_000).unwrap();
        assert!(matches_checksum(&bytes, &m.windows_x64.unwrap().sha256));
    }
}
