use serde_json::Value;
use std::collections::HashSet;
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
    for sub in ["library", "library/pdfs", "notes", "editor"] {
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
                    let _ = fs::remove_file(path);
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
            let _ = fs::write(ws_dir.join("library").join("references.json"), pretty);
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
            let md = format!(
                "---\nid: {id}\ntype: {card_type}\nlocation: \"{location}\"\n---\n\n{content}\n"
            );
            let _ = fs::write(notes_dir.join(&file_name), md);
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
            let _ = fs::write(editor_dir.join(&file_name), md);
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
        .user_agent("Trama/0.1.0 (Academic Research Workspace)")
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))
}

#[tauri::command]
fn load_project_json(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    let path = workspace_dir(&app)?.join(file_name);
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
    let ws = workspace_dir(&app)?;
    fs::write(ws.join(file_name), &payload).map_err(|e| format!("Failed to save project: {e}"))?;
    sync_project_folders(&ws, &payload);
    Ok(())
}

#[tauri::command]
fn clear_project_json(app: tauri::AppHandle, file_name: String) -> Result<(), String> {
    let path = workspace_dir(&app)?.join(file_name);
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

    let safe_name = file_name.replace(['/', '\\'], "_");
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
    let safe_name = file_name.replace(['/', '\\'], "_");
    let dest = workspace_dir(&app)?
        .join("library")
        .join("pdfs")
        .join(safe_name);
    fs::write(dest, bytes).map_err(|e| format!("Failed to save PDF to disk: {e}"))
}

#[tauri::command]
fn read_pdf_bytes(app: tauri::AppHandle, file_name: String) -> Result<Vec<u8>, String> {
    let safe_name = file_name.replace(['/', '\\'], "_");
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

#[derive(serde::Serialize)]
struct LatexCompileResult {
    ok: bool,
    engine: Option<String>,
    pdf_path: Option<String>,
    message: String,
}

fn find_latex_engine() -> Option<(String, std::path::PathBuf)> {
    let candidates = ["tectonic", "xelatex", "pdflatex", "lualatex"];
    let search_dirs = [
        "/Library/TeX/texbin",
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
    ];

    for engine in candidates {
        if let Ok(output) = Command::new("which").arg(engine).output() {
            if output.status.success() {
                let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
                if !path.is_empty() {
                    return Some((engine.to_string(), std::path::PathBuf::from(path)));
                }
            }
        }
        for dir in search_dirs {
            let full = std::path::Path::new(dir).join(engine);
            if full.exists() {
                return Some((engine.to_string(), full));
            }
        }
    }
    None
}

#[tauri::command]
fn compile_latex_to_pdf(
    app: tauri::AppHandle,
    tex_content: String,
    bib_content: String,
) -> Result<LatexCompileResult, String> {
    let ws = workspace_dir(&app)?;
    let editor_dir = ws.join("editor");
    fs::create_dir_all(&editor_dir).map_err(|e| format!("Failed to create editor dir: {e}"))?;

    let tex_path = editor_dir.join("trama-manuscript.tex");
    let bib_path = editor_dir.join("trama-references.bib");
    let pdf_path = editor_dir.join("trama-manuscript.pdf");

    fs::write(&tex_path, tex_content).map_err(|e| format!("Failed to write .tex: {e}"))?;
    fs::write(&bib_path, bib_content).map_err(|e| format!("Failed to write .bib: {e}"))?;

    let Some((engine, bin_path)) = find_latex_engine() else {
        return Ok(LatexCompileResult {
            ok: false,
            engine: None,
            pdf_path: None,
            message: "No local LaTeX engine found (tectonic, xelatex, pdflatex, or lualatex). Saved .tex and .bib to workspace/editor/; install Tectonic or MacTeX/TeX Live, or use the PDF button for instant print-to-PDF.".to_string(),
        });
    };

    let output = if engine == "tectonic" {
        Command::new(&bin_path)
            .arg(&tex_path)
            .current_dir(&editor_dir)
            .output()
            .map_err(|e| format!("Failed to run {engine}: {e}"))?
    } else {
        let first = Command::new(&bin_path)
            .args(["-interaction=nonstopmode", "-halt-on-error", "trama-manuscript.tex"])
            .current_dir(&editor_dir)
            .output()
            .map_err(|e| format!("Failed to run {engine}: {e}"))?;
        if first.status.success() {
            if let Ok(bibtex_out) = Command::new("bibtex")
                .arg("trama-manuscript")
                .current_dir(&editor_dir)
                .output()
            {
                let _ = bibtex_out;
                let _ = Command::new(&bin_path)
                    .args(["-interaction=nonstopmode", "trama-manuscript.tex"])
                    .current_dir(&editor_dir)
                    .output();
            }
            Command::new(&bin_path)
                .args(["-interaction=nonstopmode", "trama-manuscript.tex"])
                .current_dir(&editor_dir)
                .output()
                .map_err(|e| format!("Failed to run {engine}: {e}"))?
        } else {
            first
        }
    };

    if output.status.success() && pdf_path.exists() {
        return Ok(LatexCompileResult {
            ok: true,
            engine: Some(engine.clone()),
            pdf_path: Some(pdf_path.to_string_lossy().to_string()),
            message: format!("Compiled PDF with {engine} at {}", pdf_path.to_string_lossy()),
        });
    }

    let stderr = String::from_utf8_lossy(&output.stderr);
    let stdout = String::from_utf8_lossy(&output.stdout);
    let excerpt = if !stderr.trim().is_empty() {
        stderr.chars().take(400).collect::<String>()
    } else {
        stdout.chars().rev().take(400).collect::<String>().chars().rev().collect::<String>()
    };

    Ok(LatexCompileResult {
        ok: false,
        engine: Some(engine.clone()),
        pdf_path: None,
        message: format!("{engine} compilation failed: {excerpt}"),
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
            compile_latex_to_pdf,
            http_get_text,
            get_workspace_path,
            open_workspace_folder,
            pick_workspace_folder,
            set_active_project_folder
        ])
        .run(tauri::generate_context!())
        .expect("error while running Trama desktop application");
}
