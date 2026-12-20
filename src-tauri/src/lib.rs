use hayagriva::archive::{locales as hayagriva_locales, ArchivedStyle};
use hayagriva::citationberg::{IndependentStyle, LocaleCode, Style};
use hayagriva::io::{from_biblatex_str, to_yaml_str};
use hayagriva::{BibliographyDriver, BibliographyRequest, CitationItem, CitationRequest};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;
use tauri::Manager;

fn workspace_root_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    let config_file = base.join("workspace_path.txt");
    let root = if let Ok(custom) = fs::read_to_string(&config_file) {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            PathBuf::from(trimmed)
        } else {
            base.join("workspace")
        }
    } else {
        base.join("workspace")
    };
    Ok(root)
}

fn workspace_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    let root = workspace_root_dir(app)?;
    let active_file = base.join("active_project.txt");
    let dir = if let Ok(proj) = fs::read_to_string(&active_file) {
        let slug = sanitize_slug(proj.trim());
        if !slug.is_empty() {
            root.join(slug)
        } else {
            root
        }
    } else {
        root
    };
    for sub in [
        "library",
        "library/pdfs",
        "notes",
        "editor",
        "editor/assets",
        "exports",
        ".trama",
        ".trama/thumb-cache",
    ] {
        fs::create_dir_all(dir.join(sub))
            .map_err(|e| format!("Failed to create workspace folder {sub}: {e}"))?;
    }
    Ok(dir)
}

fn sanitize_slug(raw: &str) -> String {
    let cleaned: String = raw
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let collapsed = cleaned
        .split('-')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    if collapsed.is_empty() {
        "untitled".to_string()
    } else {
        collapsed
    }
}

fn clean_stale_markdown_files(dir: &PathBuf, expected_names: &HashSet<String>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()) == Some("md") {
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                if !expected_names.contains(name) {
                    if let Err(e) = fs::remove_file(&path) {
                        eprintln!("[trama] Failed to remove stale markdown {}: {e}", path.display());
                    }
                }
            }
        }
    }
}

fn sync_project_folders(ws_dir: &PathBuf, payload: &str) {
    let Ok(parsed) = serde_json::from_str::<Value>(payload) else {
        return;
    };

    // 1. library/references.json
    if let Some(refs) = parsed.get("references") {
        if let Ok(pretty) = serde_json::to_string_pretty(refs) {
            let target = ws_dir.join("library").join("references.json");
            if let Err(e) = fs::write(&target, pretty) {
                eprintln!("[trama] Failed to write {}: {e}", target.display());
            }
        }
    }

    // 2. notes/<id>.md
    if let Some(cards) = parsed.get("noteCards").and_then(|v| v.as_array()) {
        let notes_dir = ws_dir.join("notes");
        let mut expected_notes = HashSet::new();
        for card in cards {
            let id = card.get("id").and_then(|v| v.as_str()).unwrap_or("note");
            let card_type = card.get("type").and_then(|v| v.as_str()).unwrap_or("note");
            let location = card.get("location").and_then(|v| v.as_str()).unwrap_or("");
            let content = card.get("content").and_then(|v| v.as_str()).unwrap_or("");
            let file_name = format!("{}.md", sanitize_slug(id));
            let escaped_loc = location
                .replace('\\', "\\\\")
                .replace('"', "\\\"")
                .replace(['\r', '\n'], " ");
            let md = format!(
                "---\nid: {id}\ntype: {card_type}\nlocation: \"{escaped_loc}\"\n---\n\n{content}\n"
            );
            let target = notes_dir.join(&file_name);
            if let Err(e) = fs::write(&target, md) {
                eprintln!("[trama] Failed to write note {}: {e}", target.display());
            }
            expected_notes.insert(file_name);
        }
        clean_stale_markdown_files(&notes_dir, &expected_notes);
    }

    // 3. editor/<order>-<title>.md
    if let Some(sections) = parsed.get("sections").and_then(|v| v.as_array()) {
        let editor_dir = ws_dir.join("editor");
        let mut expected_sections = HashSet::new();
        for (idx, sec) in sections.iter().enumerate() {
            let order = sec.get("order").and_then(|v| v.as_u64()).unwrap_or(idx as u64);
            let title = sec.get("title").and_then(|v| v.as_str()).unwrap_or("section");
            let content = sec.get("content").and_then(|v| v.as_str()).unwrap_or("");
            let file_name = format!("{:02}-{}.md", order + 1, sanitize_slug(title));
            let md = format!("# {title}\n\n{content}\n");
            let target = editor_dir.join(&file_name);
            if let Err(e) = fs::write(&target, md) {
                eprintln!("[trama] Failed to write section {}: {e}", target.display());
            }
            expected_sections.insert(file_name);
        }
        clean_stale_markdown_files(&editor_dir, &expected_sections);
    }
}

fn validate_http_url(url: &str) -> Result<(), String> {
    if url.starts_with("https://") || url.starts_with("http://") {
        Ok(())
    } else {
        Err("Only http:// and https:// URLs are supported.".to_string())
    }
}

fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .user_agent("Trama/0.1.1 (Academic Research Workspace; mailto:trama-app@users.noreply.github.com)")
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))
}

fn sanitize_file_name(file_name: &str) -> Result<&str, String> {
    if file_name.is_empty()
        || file_name.contains('/')
        || file_name.contains('\\')
        || file_name.contains("..")
    {
        return Err(format!("Invalid file name: {file_name}"));
    }
    Ok(file_name)
}

#[tauri::command]
fn load_project_json(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    let safe_name = sanitize_file_name(&file_name)?;
    let path = workspace_dir(&app)?.join(safe_name);
    if !path.exists() {
        return Ok(None);
    }
    fs::read_to_string(path)
        .map(Some)
        .map_err(|e| format!("Failed to read project: {e}"))
}

#[tauri::command]
fn save_project_json(
    app: tauri::AppHandle,
    file_name: String,
    payload: String,
) -> Result<(), String> {
    let safe_name = sanitize_file_name(&file_name)?;
    let ws = workspace_dir(&app)?;
    fs::write(ws.join(safe_name), &payload).map_err(|e| format!("Failed to save project: {e}"))?;
    sync_project_folders(&ws, &payload);
    Ok(())
}

#[tauri::command]
fn clear_project_json(app: tauri::AppHandle, file_name: String) -> Result<(), String> {
    let safe_name = sanitize_file_name(&file_name)?;
    let path = workspace_dir(&app)?.join(safe_name);
    if path.exists() {
        fs::remove_file(path).map_err(|e| format!("Failed to clear project: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
async fn download_pdf_to_workspace(
    app: tauri::AppHandle,
    _reference_id: String,
    file_name: String,
    url: String,
) -> Result<Vec<u8>, String> {
    validate_http_url(&url)?;
    let client = build_http_client()?;
    let response = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Network error downloading PDF: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("Server returned status {}", response.status()));
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("Failed to read PDF bytes: {e}"))?;

    if !bytes.starts_with(b"%PDF") {
        return Err("Downloaded resource is not a valid PDF binary.".to_string());
    }

    let safe_name = file_name.replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "_");
    let dest = workspace_dir(&app)?
        .join("library")
        .join("pdfs")
        .join(safe_name);
    fs::write(&dest, &bytes).map_err(|e| format!("Failed to write PDF to disk: {e}"))?;

    Ok(bytes.to_vec())
}

#[tauri::command]
fn save_pdf_bytes(
    app: tauri::AppHandle,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let safe_name = file_name.replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "_");
    let dest = workspace_dir(&app)?
        .join("library")
        .join("pdfs")
        .join(safe_name);
    fs::write(dest, bytes).map_err(|e| format!("Failed to save PDF to disk: {e}"))
}

#[tauri::command]
fn read_pdf_bytes(app: tauri::AppHandle, file_name: String) -> Result<Vec<u8>, String> {
    let safe_name = file_name.replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "_");
    let path = workspace_dir(&app)?
        .join("library")
        .join("pdfs")
        .join(safe_name);
    fs::read(path).map_err(|e| format!("Failed to read local PDF: {e}"))
}

#[tauri::command]
async fn http_get_text(url: String) -> Result<String, String> {
    validate_http_url(&url)?;
    let client = build_http_client()?;

    let response = client
        .get(&url)
        .header("Accept", "application/json, application/atom+xml, text/xml;q=0.9, */*;q=0.8")
        .send()
        .await
        .map_err(|e| format!("Network error: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("Remote server returned status {}", response.status()));
    }

    response
        .text()
        .await
        .map_err(|e| format!("Failed to read response body: {e}"))
}

#[tauri::command]
fn list_workspace_pdfs(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let pdfs_dir = workspace_dir(&app)?.join("library").join("pdfs");
    let entries = fs::read_dir(pdfs_dir).map_err(|e| format!("Failed to read pdfs dir: {e}"))?;
    let mut names = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if path.extension().and_then(|e| e.to_str()).map(|s| s.eq_ignore_ascii_case("pdf")) == Some(true) {
            if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                names.push(name.to_string());
            }
        }
    }
    Ok(names)
}

#[tauri::command]
fn save_image_bytes(
    app: tauri::AppHandle,
    file_name: String,
    bytes: Vec<u8>,
) -> Result<String, String> {
    let ws = workspace_dir(&app)?;
    let assets_dir = ws.join("editor").join("assets");
    fs::create_dir_all(&assets_dir).map_err(|e| format!("Failed to create assets dir: {e}"))?;
    let safe_name = std::path::Path::new(&file_name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("image.png")
        .replace("..", "");
    let target = assets_dir.join(&safe_name);
    fs::write(&target, bytes).map_err(|e| format!("Failed to write image: {e}"))?;
    Ok(safe_name)
}

#[tauri::command]
fn read_image_bytes(app: tauri::AppHandle, file_name: String) -> Result<Vec<u8>, String> {
    let ws = workspace_dir(&app)?;
    let safe_name = std::path::Path::new(&file_name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("image.png")
        .replace("..", "");
    let path = ws.join("editor").join("assets").join(&safe_name);
    fs::read(&path).map_err(|e| format!("Failed to read image {safe_name}: {e}"))
}

fn find_binary(candidates: &[&str]) -> Option<(String, std::path::PathBuf)> {
    let search_dirs = [
        "/Library/TeX/texbin",
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
    ];

    let exe_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_path_buf()));

    for bin in candidates {
        // 1. Check bundled Tauri sidecars next to the executable (production bundle)
        if let Some(ref dir) = exe_dir {
            for suffix in ["", ".exe"] {
                let candidate = dir.join(format!("{bin}{suffix}"));
                if candidate.exists() {
                    return Some(((*bin).to_string(), candidate));
                }
            }
            // 2. Check src-tauri/binaries/ during `tauri dev`
            if let Some(binaries_dir) = dir
                .parent()
                .and_then(|p| p.parent())
                .map(|p| p.join("binaries"))
            {
                if let Ok(entries) = fs::read_dir(&binaries_dir) {
                    for entry in entries.flatten() {
                        let name = entry.file_name().to_string_lossy().to_string();
                        if name == *bin || name.starts_with(&format!("{bin}-")) {
                            return Some(((*bin).to_string(), entry.path()));
                        }
                    }
                }
            }
        }

        if let Ok(output) = Command::new("which").arg(bin).output() {
            if output.status.success() {
                let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
                if !path.is_empty() {
                    return Some(((*bin).to_string(), std::path::PathBuf::from(path)));
                }
            }
        }
        for dir in search_dirs {
            let full = std::path::Path::new(dir).join(bin);
            if full.exists() {
                return Some(((*bin).to_string(), full));
            }
        }
    }
    None
}

#[derive(serde::Serialize)]
struct PublishingEnginesStatus {
    typst: Option<String>,
}

#[tauri::command]
fn get_publishing_engines() -> PublishingEnginesStatus {
    PublishingEnginesStatus {
        typst: find_binary(&["typst"]).map(|(n, _)| n),
    }
}

#[derive(serde::Serialize)]
struct PandocExportResult {
    ok: bool,
    saved_path: Option<String>,
    message: String,
}

const ABNT_CSL: &str = include_str!("../resources/abnt.csl");

fn compile_typst_workspace(
    app: &tauri::AppHandle,
    typ_content: &str,
    bib_content: &str,
    use_custom_typst: bool,
) -> Result<Result<PathBuf, String>, String> {
    let Some((_, typst_bin)) = find_binary(&["typst"]) else {
        return Ok(Err("Typst binary not found.".to_string()));
    };

    let ws = workspace_dir(app)?;
    let editor_dir = ws.join("editor");
    let exports_dir = ws.join("exports");
    let library_dir = ws.join("library");
    fs::create_dir_all(&editor_dir).map_err(|e| format!("Failed to create editor dir: {e}"))?;
    fs::create_dir_all(&exports_dir).map_err(|e| format!("Failed to create exports dir: {e}"))?;
    fs::create_dir_all(&library_dir).map_err(|e| format!("Failed to create library dir: {e}"))?;

    let managed_typ_path = editor_dir.join("trama-manuscript.typ");
    let custom_typ_path = editor_dir.join("trama-custom.typ");
    // editor/trama-references.bib stays adjacent to the .typ entry file so
    // `#bibliography("trama-references.bib", ...)` resolves cleanly in both
    // managed and custom modes. When references exist, we also mirror the file
    // to library/references.bib without deleting any legacy files.
    let bib_path = editor_dir.join("trama-references.bib");
    let library_bib_path = library_dir.join("references.bib");
    let abnt_csl_path = editor_dir.join("abnt.csl");
    let pdf_path = exports_dir.join("trama-typst-output.pdf");

    fs::write(&bib_path, bib_content).map_err(|e| format!("Failed to write .bib: {e}"))?;
    if !bib_content.trim().is_empty() {
        fs::write(&library_bib_path, bib_content)
            .map_err(|e| format!("Failed to write library/references.bib: {e}"))?;
    }
    fs::write(&abnt_csl_path, ABNT_CSL).map_err(|e| format!("Failed to write abnt.csl: {e}"))?;

    let entry_file = if use_custom_typst {
        if !custom_typ_path.exists() {
            fs::write(&custom_typ_path, typ_content)
                .map_err(|e| format!("Failed to initialize trama-custom.typ: {e}"))?;
        }
        "trama-custom.typ"
    } else {
        fs::write(&managed_typ_path, typ_content).map_err(|e| format!("Failed to write .typ: {e}"))?;
        "trama-manuscript.typ"
    };

    let output = Command::new(&typst_bin)
        .current_dir(&editor_dir)
        .args([
            "compile",
            entry_file,
            &pdf_path.to_string_lossy(),
        ])
        .output()
        .map_err(|e| format!("Failed to run typst: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Ok(Err(format!(
            "Typst compile failed: {}",
            stderr.lines().take(5).collect::<Vec<_>>().join(" ")
        )));
    }

    Ok(Ok(pdf_path))
}

#[derive(serde::Serialize)]
struct HayagrivaFormatResult {
    ok: bool,
    bibliography: Vec<String>,
    inline_citations: HashMap<String, String>,
    yaml: Option<String>,
    message: String,
}

#[tauri::command]
fn format_bibliography_hayagriva(
    bib_content: String,
    style_id: String,
    cite_keys: Vec<String>,
    locale: Option<String>,
) -> Result<HayagrivaFormatResult, String> {
    if bib_content.trim().is_empty() {
        return Ok(HayagrivaFormatResult {
            ok: true,
            bibliography: Vec::new(),
            inline_citations: HashMap::new(),
            yaml: Some(String::new()),
            message: "No references to format.".to_string(),
        });
    }

    let library = match from_biblatex_str(&bib_content) {
        Ok(lib) => lib,
        Err(errs) => {
            let msg = errs
                .into_iter()
                .take(3)
                .map(|e| format!("{e:?}"))
                .collect::<Vec<_>>()
                .join("; ");
            return Ok(HayagrivaFormatResult {
                ok: false,
                bibliography: Vec::new(),
                inline_citations: HashMap::new(),
                yaml: None,
                message: format!("BibLaTeX parse error: {msg}"),
            });
        }
    };

    let yaml = match to_yaml_str(&library) {
        Ok(s) => Some(s),
        Err(e) => {
            eprintln!("[trama] Hayagriva YAML serialization failed: {e}");
            None
        }
    };

    let requested = style_id.trim();
    let candidates: Vec<&str> = match requested {
        "chicago-notes" | "chicago" => vec!["chicago-fullnote-bibliography", "chicago-notes", "chicago-author-date"],
        "mla" => vec!["modern-language-association", "mla"],
        "acm" | "acm-sig-proceedings" => vec!["association-for-computing-machinery", "acm-sig-proceedings"],
        "harvard" => vec!["harvard-cite-them-right", "harvard"],
        "springer-lncs" => vec!["springer-lecture-notes-in-computer-science"],
        other => vec![other],
    };

    let style = if requested.is_empty() || requested == "abnt" || requested == "abnt.csl" {
        IndependentStyle::from_xml(ABNT_CSL)
            .map_err(|e| format!("Failed to parse bundled abnt.csl: {e:?}"))?
    } else if let Some(archived) = candidates.into_iter().find_map(ArchivedStyle::by_name) {
        match archived.get() {
            Style::Independent(indep) => indep,
            Style::Dependent(_) => {
                return Ok(HayagrivaFormatResult {
                    ok: false,
                    bibliography: Vec::new(),
                    inline_citations: HashMap::new(),
                    yaml,
                    message: format!("Style '{style_id}' is dependent and cannot be used directly."),
                });
            }
        }
    } else {
        let Some(apa) = ArchivedStyle::by_name("apa") else {
            return Err("Fallback APA style missing from Hayagriva archive.".to_string());
        };
        match apa.get() {
            Style::Independent(indep) => indep,
            Style::Dependent(_) => return Err("Archived APA style is dependent.".to_string()),
        }
    };

    let all_locales = hayagriva_locales();
    let locale_code = locale.and_then(|l| {
        let t = l.trim();
        if t.is_empty() {
            None
        } else {
            Some(LocaleCode(t.to_string()))
        }
    });

    let mut target_keys: Vec<String> = Vec::new();
    let mut driver = BibliographyDriver::new();

    if cite_keys.is_empty() {
        for entry in library.iter() {
            target_keys.push(entry.key().to_string());
            driver.citation(CitationRequest::new(
                vec![CitationItem::with_entry(entry)],
                &style,
                locale_code.clone(),
                &all_locales,
                None,
            ));
        }
    } else {
        for key in &cite_keys {
            if let Some(entry) = library.get(key) {
                target_keys.push(key.clone());
                driver.citation(CitationRequest::new(
                    vec![CitationItem::with_entry(entry)],
                    &style,
                    locale_code.clone(),
                    &all_locales,
                    None,
                ));
            }
        }
    }

    let rendered = driver.finish(BibliographyRequest::new(&style, locale_code, &all_locales));

    let mut inline_citations = HashMap::new();
    for (idx, cite_res) in rendered.citations.iter().enumerate() {
        if let Some(key) = target_keys.get(idx) {
            inline_citations.insert(key.clone(), format!("{:#}", cite_res.citation));
        }
    }

    let bibliography = rendered
        .bibliography
        .map(|b| {
            b.items
                .into_iter()
                .map(|row| {
                    let prefix = row
                        .first_field
                        .map(|f| format!("{f:#} "))
                        .unwrap_or_default();
                    format!("{prefix}{:#}", row.content)
                })
                .collect()
        })
        .unwrap_or_default();

    Ok(HayagrivaFormatResult {
        ok: true,
        bibliography,
        inline_citations,
        yaml,
        message: format!("Formatted {} reference(s) via Hayagriva.", library.len()),
    })
}

#[tauri::command]
async fn fetch_remote_pdf_bytes(url: String) -> Result<Vec<u8>, String> {
    validate_http_url(&url)?;
    let client = build_http_client()?;
    let response = client
        .get(&url)
        .header("Accept", "application/pdf,*/*;q=0.8")
        .send()
        .await
        .map_err(|e| format!("Network error fetching PDF: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("Server returned status {}", response.status()));
    }

    let bytes = response
        .bytes()
        .await
        .map_err(|e| format!("Failed to read PDF bytes: {e}"))?;

    if !bytes.starts_with(b"%PDF") {
        return Err("Remote resource is not a %PDF binary (likely HTML landing page).".to_string());
    }

    Ok(bytes.to_vec())
}

fn sanitize_thumb_key(raw: &str) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .take(96)
        .collect()
}

#[tauri::command]
fn read_thumbnail_cache(app: tauri::AppHandle, cache_key: String) -> Result<Option<String>, String> {
    let safe = sanitize_thumb_key(&cache_key);
    if safe.is_empty() {
        return Ok(None);
    }
    let ws = workspace_dir(&app)?;
    let file_name = format!("{safe}.txt");
    let primary_path = ws.join(".trama").join("thumb-cache").join(&file_name);
    if primary_path.exists() {
        return fs::read_to_string(&primary_path)
            .map(Some)
            .map_err(|e| format!("Failed to read thumbnail cache: {e}"));
    }
    let legacy_path = ws.join("editor").join("thumb-cache").join(&file_name);
    if legacy_path.exists() {
        return fs::read_to_string(&legacy_path)
            .map(Some)
            .map_err(|e| format!("Failed to read legacy thumbnail cache: {e}"));
    }
    Ok(None)
}

#[tauri::command]
fn write_thumbnail_cache(
    app: tauri::AppHandle,
    cache_key: String,
    data_url: String,
) -> Result<(), String> {
    let safe = sanitize_thumb_key(&cache_key);
    if safe.is_empty() {
        return Ok(());
    }
    let dir = workspace_dir(&app)?.join(".trama").join("thumb-cache");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create thumb-cache dir: {e}"))?;
    fs::write(dir.join(format!("{safe}.txt")), data_url)
        .map_err(|e| format!("Failed to write thumbnail cache: {e}"))
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    validate_http_url(&url)?;
    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg(&url).status();
    #[cfg(target_os = "windows")]
    let status = Command::new("cmd").args(["/C", "start", "", &url]).status();
    #[cfg(target_os = "linux")]
    let status = Command::new("xdg-open").arg(&url).status();

    let status = status.map_err(|e| format!("Failed to open URL: {e}"))?;
    if !status.success() {
        return Err(format!("Browser command exited with {:?}", status.code()));
    }
    Ok(())
}

#[tauri::command]
fn read_custom_typst_file(
    app: tauri::AppHandle,
    fallback_typ_content: String,
) -> Result<String, String> {
    let ws = workspace_dir(&app)?;
    let editor_dir = ws.join("editor");
    fs::create_dir_all(&editor_dir).map_err(|e| format!("Failed to create editor dir: {e}"))?;
    let custom_typ_path = editor_dir.join("trama-custom.typ");
    if !custom_typ_path.exists() {
        fs::write(&custom_typ_path, &fallback_typ_content)
            .map_err(|e| format!("Failed to initialize trama-custom.typ: {e}"))?;
        return Ok(fallback_typ_content);
    }
    fs::read_to_string(&custom_typ_path)
        .map_err(|e| format!("Failed to read trama-custom.typ: {e}"))
}

#[tauri::command]
fn write_custom_typst_file(app: tauri::AppHandle, content: String) -> Result<(), String> {
    let ws = workspace_dir(&app)?;
    let editor_dir = ws.join("editor");
    fs::create_dir_all(&editor_dir).map_err(|e| format!("Failed to create editor dir: {e}"))?;
    let custom_typ_path = editor_dir.join("trama-custom.typ");
    fs::write(&custom_typ_path, content)
        .map_err(|e| format!("Failed to write trama-custom.typ: {e}"))
}

#[tauri::command]
fn preview_typst_pdf(
    app: tauri::AppHandle,
    typ_content: String,
    bib_content: String,
    use_custom_typst: Option<bool>,
) -> Result<PandocExportResult, String> {
    let pdf_path = match compile_typst_workspace(
        &app,
        &typ_content,
        &bib_content,
        use_custom_typst.unwrap_or(false),
    )? {
        Ok(p) => p,
        Err(msg) => {
            return Ok(PandocExportResult {
                ok: false,
                saved_path: None,
                message: msg,
            });
        }
    };

    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg(&pdf_path).status();
    #[cfg(target_os = "windows")]
    let status = Command::new("explorer").arg(&pdf_path).status();
    #[cfg(target_os = "linux")]
    let status = Command::new("xdg-open").arg(&pdf_path).status();

    let status = status.map_err(|e| format!("Failed to open PDF preview: {e}"))?;
    if !status.success() {
        return Ok(PandocExportResult {
            ok: false,
            saved_path: None,
            message: format!("System PDF viewer returned exit code {:?}.", status.code()),
        });
    }
    Ok(PandocExportResult {
        ok: true,
        saved_path: Some(pdf_path.to_string_lossy().to_string()),
        message: "Opened Typst PDF preview.".to_string(),
    })
}

#[tauri::command]
fn compile_typst_to_pdf(
    app: tauri::AppHandle,
    typ_content: String,
    bib_content: String,
    default_name: String,
    use_custom_typst: Option<bool>,
) -> Result<PandocExportResult, String> {
    let pdf_path = match compile_typst_workspace(
        &app,
        &typ_content,
        &bib_content,
        use_custom_typst.unwrap_or(false),
    )? {
        Ok(p) => p,
        Err(msg) => {
            return Ok(PandocExportResult {
                ok: false,
                saved_path: None,
                message: msg,
            });
        }
    };

    let bytes = fs::read(&pdf_path).map_err(|e| format!("Failed to read typst PDF: {e}"))?;
    let saved_path = save_file_with_dialog(default_name, bytes)?;
    Ok(PandocExportResult {
        ok: saved_path.is_some(),
        saved_path: saved_path.clone(),
        message: if let Some(p) = saved_path {
            format!("Typst PDF saved to {p}")
        } else {
            "Save cancelled.".to_string()
        },
    })
}

#[tauri::command]
fn get_workspace_path(app: tauri::AppHandle) -> Result<String, String> {
    let ws = workspace_dir(&app)?;
    Ok(ws.to_string_lossy().to_string())
}

#[tauri::command]
fn open_workspace_folder(app: tauri::AppHandle) -> Result<(), String> {
    let ws = workspace_dir(&app)?;
    #[cfg(target_os = "macos")]
    let status = Command::new("open").arg(&ws).status();
    #[cfg(target_os = "windows")]
    let status = Command::new("explorer").arg(&ws).status();
    #[cfg(target_os = "linux")]
    let status = Command::new("xdg-open").arg(&ws).status();

    status
        .map(|_| ())
        .map_err(|e| format!("Failed to open folder: {e}"))
}

#[tauri::command]
fn pick_workspace_folder(app: tauri::AppHandle) -> Result<Option<String>, String> {
    #[cfg(target_os = "macos")]
    let output = Command::new("osascript")
        .args([
            "-e",
            "POSIX path of (choose folder with prompt \"Select Trama Workspace Folder\")",
        ])
        .output()
        .map_err(|e| format!("Failed to open folder picker: {e}"))?;

    #[cfg(target_os = "windows")]
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description = 'Select Trama Workspace Folder'; if ($f.ShowDialog() -eq 'OK') { $f.SelectedPath }",
        ])
        .output()
        .map_err(|e| format!("Failed to open folder picker: {e}"))?;

    #[cfg(target_os = "linux")]
    let output = Command::new("zenity")
        .args([
            "--file-selection",
            "--directory",
            "--title=Select Trama Workspace Folder",
        ])
        .output()
        .map_err(|e| format!("Failed to open folder picker: {e}"))?;

    if !output.status.success() {
        // User cancelled the dialog
        return Ok(None);
    }

    let selected = String::from_utf8_lossy(&output.stdout).trim().trim_end_matches(['/', '\\']).to_string();
    if selected.is_empty() {
        return Ok(None);
    }

    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    fs::create_dir_all(&base)
        .map_err(|e| format!("Failed to create app data dir: {e}"))?;
    fs::write(base.join("workspace_path.txt"), &selected)
        .map_err(|e| format!("Failed to save workspace path: {e}"))?;

    let ws = workspace_dir(&app)?;
    Ok(Some(ws.to_string_lossy().to_string()))
}

#[tauri::command]
fn set_active_project_folder(app: tauri::AppHandle, project_name: String) -> Result<String, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    fs::create_dir_all(&base)
        .map_err(|e| format!("Failed to create app data dir: {e}"))?;
    let slug = sanitize_slug(&project_name);
    let effective = if slug.is_empty() {
        "default-project".to_string()
    } else {
        slug
    };
    fs::write(base.join("active_project.txt"), &effective)
        .map_err(|e| format!("Failed to save active project folder: {e}"))?;
    let ws = workspace_dir(&app)?;
    Ok(ws.to_string_lossy().to_string())
}

#[tauri::command]
fn rename_workspace_folder(
    app: tauri::AppHandle,
    old_name: String,
    new_name: String,
) -> Result<(), String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    let root = workspace_root_dir(&app)?;
    let old_slug = sanitize_slug(old_name.trim());
    let new_slug = sanitize_slug(new_name.trim());
    if old_slug != new_slug {
        let old_dir = root.join(&old_slug);
        let new_dir = root.join(&new_slug);
        if old_dir.exists() && !new_dir.exists() {
            fs::rename(&old_dir, &new_dir)
                .map_err(|e| format!("Failed to rename workspace folder: {e}"))?;
        }
    }
    if let Err(e) = fs::create_dir_all(&base) {
        eprintln!("[trama] Failed to create workspace base dir {}: {e}", base.display());
    }
    fs::write(base.join("active_project.txt"), &new_slug)
        .map_err(|e| format!("Failed to save active project folder: {e}"))?;
    Ok(())
}

#[tauri::command]
fn delete_workspace_folder(app: tauri::AppHandle, project_name: String) -> Result<(), String> {
    let root = workspace_root_dir(&app)?;
    let slug = sanitize_slug(project_name.trim());
    let target = root.join(&slug);
    if target.exists() && target != root {
        fs::remove_dir_all(&target)
            .map_err(|e| format!("Failed to delete workspace folder: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn save_file_with_dialog(default_name: String, bytes: Vec<u8>) -> Result<Option<String>, String> {
    let safe_name = default_name
        .replace(['"', '\'', '\\', '/', '\n', '\r'], "_");

    #[cfg(target_os = "macos")]
    let output = Command::new("osascript")
        .args([
            "-e",
            &format!(
                "POSIX path of (choose file name with prompt \"Save Exported File\" default name \"{safe_name}\")"
            ),
        ])
        .output()
        .map_err(|e| format!("Failed to open save dialog: {e}"))?;

    #[cfg(target_os = "windows")]
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            &format!(
                "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object System.Windows.Forms.SaveFileDialog; $f.FileName = '{safe_name}'; if ($f.ShowDialog() -eq 'OK') {{ $f.FileName }}"
            ),
        ])
        .output()
        .map_err(|e| format!("Failed to open save dialog: {e}"))?;

    #[cfg(target_os = "linux")]
    let output = Command::new("zenity")
        .args([
            "--file-selection",
            "--save",
            "--confirm-overwrite",
            &format!("--filename={safe_name}"),
        ])
        .output()
        .map_err(|e| format!("Failed to open save dialog: {e}"))?;

    if !output.status.success() {
        return Ok(None);
    }

    let selected = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if selected.is_empty() {
        return Ok(None);
    }

    fs::write(&selected, &bytes).map_err(|e| format!("Failed to write file: {e}"))?;
    Ok(Some(selected))
}

#[tauri::command]
fn print_current_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window
        .print()
        .map_err(|e| format!("Failed to open print dialog: {e}"))
}

#[tauri::command]
fn set_window_fullscreen(window: tauri::Window, fullscreen: bool) -> Result<(), String> {
    window
        .set_fullscreen(fullscreen)
        .map_err(|e| format!("Failed to set window fullscreen: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            load_project_json,
            save_project_json,
            clear_project_json,
            download_pdf_to_workspace,
            save_pdf_bytes,
            read_pdf_bytes,
            list_workspace_pdfs,
            save_image_bytes,
            read_image_bytes,
            http_get_text,
            get_workspace_path,
            open_workspace_folder,
            pick_workspace_folder,
            set_active_project_folder,
            rename_workspace_folder,
            delete_workspace_folder,
            save_file_with_dialog,
            print_current_window,
            get_publishing_engines,
            fetch_remote_pdf_bytes,
            read_thumbnail_cache,
            write_thumbnail_cache,
            open_external_url,
            set_window_fullscreen,
            read_custom_typst_file,
            write_custom_typst_file,
            compile_typst_to_pdf,
            preview_typst_pdf,
            format_bibliography_hayagriva
        ])
        .run(tauri::generate_context!())
        .expect("error while running Trama desktop application");
}
