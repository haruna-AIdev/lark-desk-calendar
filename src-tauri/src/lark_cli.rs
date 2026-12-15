use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::Pin;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tokio::process::Command;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Maximum window per Feishu instance_view call (~40 days API limit; 38 days covers 5-week months in 1 call)
const MAX_CHUNK_SECONDS: i64 = 38 * 86_400;
const MIN_SPLIT_SECONDS: i64 = 12 * 3_600;
const MAX_ADAPTIVE_SPLIT_DEPTH: u8 = 5;
const CLI_TIMEOUT_SECS: u64 = 25;

/// Track (event_id -> calendar_id) created by this app during the current session so Undo
/// can delete on the right calendar while NEVER deleting arbitrary old events.
fn session_created_events() -> &'static Mutex<HashMap<String, String>> {
    static IDS: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    IDS.get_or_init(|| Mutex::new(HashMap::new()))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LarkCliStatus {
    pub available: bool,
    pub version: Option<String>,
    pub binary_path: Option<String>,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CalendarInfo {
    pub calendar_id: String,
    pub summary: String,
    #[serde(default)]
    pub summary_alias: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "default_calendar_color")]
    pub color: i64,
    #[serde(default)]
    pub role: String,
    #[serde(rename = "type", default)]
    pub calendar_type: String,
    #[serde(default)]
    pub permissions: String,
}

fn default_calendar_color() -> i64 {
    -11034625 // Feishu blue
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct EventTime {
    pub timestamp: Option<String>,
    pub date: Option<String>,
    pub timezone: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EventOrganizer {
    #[serde(default)]
    pub display_name: String,
    #[serde(default)]
    pub user_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VChatInfo {
    #[serde(default)]
    pub vc_type: String,
    pub meeting_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocationInfo {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub address: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CalendarEvent {
    pub event_id: String,
    #[serde(default)]
    pub calendar_id: String,
    #[serde(default)]
    pub summary: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub start_time: EventTime,
    #[serde(default)]
    pub end_time: EventTime,
    #[serde(default = "default_event_color")]
    pub color: i64,
    #[serde(default)]
    pub status: String,
    #[serde(default)]
    pub self_rsvp_status: String,
    #[serde(default)]
    pub free_busy_status: String,
    pub event_organizer: Option<EventOrganizer>,
    pub organizer_calendar_id: Option<String>,
    pub recurring_event_id: Option<String>,
    #[serde(default)]
    pub is_exception: bool,
    pub app_link: Option<String>,
    pub vchat: Option<VChatInfo>,
    pub location: Option<LocationInfo>,
}

fn default_event_color() -> i64 {
    -1
}

#[derive(Debug, Clone)]
enum ResolvedCli {
    DirectBinary(PathBuf),
    NodeScript { node: PathBuf, script: PathBuf },
}

impl ResolvedCli {
    fn display_path(&self) -> String {
        match self {
            ResolvedCli::DirectBinary(p) => p.to_string_lossy().to_string(),
            ResolvedCli::NodeScript { script, .. } => script.to_string_lossy().to_string(),
        }
    }
}

/// Resolve the exact executable form of `lark-cli` directly on disk without ever falling back to `cmd /C`.
fn resolve_lark_cli() -> Result<ResolvedCli, String> {
    let mut search_dirs: Vec<PathBuf> = Vec::new();
    if let Ok(path_var) = std::env::var("PATH") {
        search_dirs.extend(std::env::split_paths(&path_var));
    }

    #[cfg(windows)]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            let npm_dir = PathBuf::from(appdata).join("npm");
            if !search_dirs.contains(&npm_dir) {
                search_dirs.push(npm_dir);
            }
        }
        if let Ok(local_appdata) = std::env::var("LOCALAPPDATA") {
            let pnpm_dir = PathBuf::from(&local_appdata).join("pnpm");
            if !search_dirs.contains(&pnpm_dir) {
                search_dirs.push(pnpm_dir);
            }
        }

        // 1. Direct lark-cli.exe on PATH
        for dir in &search_dirs {
            let direct = dir.join("lark-cli.exe");
            if direct.is_file() {
                return Ok(ResolvedCli::DirectBinary(direct));
            }
        }

        // 2. npm shim lark-cli.cmd -> invoke bundled native lark-cli.exe or node.exe + run.js directly
        for dir in &search_dirs {
            let shim = dir.join("lark-cli.cmd");
            if shim.is_file() {
                let native_bin = dir
                    .join("node_modules")
                    .join("@larksuite")
                    .join("cli")
                    .join("bin")
                    .join("lark-cli.exe");
                if native_bin.is_file() {
                    return Ok(ResolvedCli::DirectBinary(native_bin));
                }

                let run_js = dir
                    .join("node_modules")
                    .join("@larksuite")
                    .join("cli")
                    .join("scripts")
                    .join("run.js");
                if run_js.is_file() {
                    if let Some(node_bin) = find_executable_in_dirs(&search_dirs, "node.exe") {
                        return Ok(ResolvedCli::NodeScript {
                            node: node_bin,
                            script: run_js,
                        });
                    }
                }
            }
        }
    }

    #[cfg(not(windows))]
    {
        for dir in &search_dirs {
            let direct = dir.join("lark-cli");
            if direct.is_file() {
                return Ok(ResolvedCli::DirectBinary(direct));
            }
        }
    }

    Err("未在本机找到 lark-cli，请先安装并登录：npm install -g @larksuite/cli && lark-cli config init && lark-cli auth login".to_string())
}

#[cfg(windows)]
fn find_executable_in_dirs(dirs: &[PathBuf], file_name: &str) -> Option<PathBuf> {
    for dir in dirs {
        let candidate = dir.join(file_name);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    None
}

fn build_command(resolved: &ResolvedCli, args: &[&str]) -> Command {
    let mut cmd = match resolved {
        ResolvedCli::DirectBinary(bin) => {
            let mut c = Command::new(bin);
            c.args(args);
            c
        }
        ResolvedCli::NodeScript { node, script } => {
            let mut c = Command::new(node);
            c.arg(script);
            c.args(args);
            c
        }
    };

    #[cfg(windows)]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    // Ensure consistent UTF-8 output and non-interactive execution
    cmd.env("NO_COLOR", "1");
    cmd
}

async fn run_lark_cli(args: &[&str]) -> Result<(String, String), String> {
    let resolved = resolve_lark_cli()?;
    let mut cmd = build_command(&resolved, args);

    let output = tokio::time::timeout(Duration::from_secs(CLI_TIMEOUT_SECS), cmd.output())
        .await
        .map_err(|_| "调用 lark-cli 超时，请检查网络连接或稍后重试".to_string())?
        .map_err(|e| {
            format!(
                "无法启动 lark-cli（{}）：{}。请确认已安装并登录 lark-cli。",
                resolved.display_path(),
                e
            )
        })?;

    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();

    if !output.status.success() && stdout.is_empty() {
        return Err(if stderr.is_empty() {
            format!("lark-cli 执行失败，退出码：{:?}", output.status.code())
        } else {
            stderr
        });
    }

    Ok((stdout, resolved.display_path()))
}

fn parse_cli_json_envelope(raw: &str) -> Result<Value, String> {
    let json_slice = match raw.find('{') {
        Some(idx) => &raw[idx..],
        None => {
            return Err(format!("lark-cli 返回了非 JSON 输出：{}", raw));
        }
    };

    let val: Value = serde_json::from_str(json_slice)
        .map_err(|e| format!("解析 lark-cli JSON 失败：{}", e))?;

    if let Some(false) = val.get("ok").and_then(|v| v.as_bool()) {
        let msg = val
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
            .unwrap_or("lark-cli 接口返回错误，请检查登录状态（lark-cli auth login）");
        return Err(msg.to_string());
    }

    Ok(val)
}

#[tauri::command]
pub async fn check_lark_cli() -> LarkCliStatus {
    match run_lark_cli(&["--version"]).await {
        Ok((stdout, path)) => {
            let version = stdout
                .lines()
                .next()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            LarkCliStatus {
                available: true,
                version,
                binary_path: Some(path),
                error: None,
            }
        }
        Err(err) => LarkCliStatus {
            available: false,
            version: None,
            binary_path: None,
            error: Some(err),
        },
    }
}

#[tauri::command]
pub async fn list_calendars() -> Result<Vec<CalendarInfo>, String> {
    // `--page-all` automatically fetches all pages when a user subscribes to many calendars.
    let (stdout, _) = run_lark_cli(&[
        "calendar",
        "calendars",
        "list",
        "--page-all",
        "--as",
        "user",
        "--format",
        "json",
    ])
    .await?;

    let envelope = parse_cli_json_envelope(&stdout)?;
    let list_val = envelope
        .get("data")
        .and_then(|d| d.get("calendar_list"))
        .cloned()
        .unwrap_or_else(|| Value::Array(Vec::new()));

    let mut calendars: Vec<CalendarInfo> =
        serde_json::from_value(list_val).map_err(|e| format!("解析日历列表失败：{}", e))?;

    // Deduplicate in case paginated responses overlap
    let mut seen_ids = HashSet::new();
    calendars.retain(|c| seen_ids.insert(c.calendar_id.clone()));

    // Sort primary owner calendar first, then owned/writer calendars, then subscribed
    calendars.sort_by_key(|c| {
        if c.calendar_type == "primary" && c.role == "owner" {
            0
        } else if c.role == "owner" || c.role == "writer" {
            1
        } else {
            2
        }
    });

    Ok(calendars)
}

async fn fetch_events_chunk_raw(
    calendar_id: &str,
    start_time: i64,
    end_time: i64,
) -> Result<Vec<CalendarEvent>, String> {
    let params = serde_json::json!({
        "calendar_id": calendar_id,
        "start_time": start_time.to_string(),
        "end_time": end_time.to_string(),
    })
    .to_string();

    let (stdout, _) = run_lark_cli(&[
        "calendar",
        "events",
        "instance_view",
        "--params",
        &params,
        "--as",
        "user",
        "--format",
        "json",
    ])
    .await?;

    let envelope = parse_cli_json_envelope(&stdout)?;
    let items_val = envelope
        .get("data")
        .and_then(|d| d.get("items"))
        .cloned()
        .unwrap_or_else(|| Value::Array(Vec::new()));

    let mut events: Vec<CalendarEvent> =
        serde_json::from_value(items_val).map_err(|e| format!("解析日程列表失败：{}", e))?;

    for ev in &mut events {
        ev.calendar_id = calendar_id.to_string();
    }

    Ok(events)
}

fn looks_like_instance_limit_error(err: &str) -> bool {
    let lower = err.to_lowercase();
    lower.contains("1000")
        || lower.contains("too many")
        || lower.contains("limit exceeded")
        || lower.contains("191003")
        || err.contains("数量超过")
        || err.contains("上限")
}

/// Adaptive binary-split fetch: if a dense shared calendar hits Feishu's 1,000-instance window cap,
/// automatically bisect the time range (up to MAX_ADAPTIVE_SPLIT_DEPTH) so no events are silently dropped.
fn fetch_events_chunk_adaptive(
    calendar_id: String,
    start_time: i64,
    end_time: i64,
    depth: u8,
) -> Pin<Box<dyn Future<Output = Result<Vec<CalendarEvent>, String>> + Send>> {
    Box::pin(async move {
        let span = end_time - start_time;
        let can_split = depth < MAX_ADAPTIVE_SPLIT_DEPTH && span > MIN_SPLIT_SECONDS;

        match fetch_events_chunk_raw(&calendar_id, start_time, end_time).await {
            Ok(items) => {
                if items.len() >= 1000 && can_split {
                    let mid = start_time + span / 2;
                    let left = fetch_events_chunk_adaptive(calendar_id.clone(), start_time, mid, depth + 1).await?;
                    let right = fetch_events_chunk_adaptive(calendar_id, mid, end_time, depth + 1).await?;
                    let mut merged = left;
                    merged.extend(right);
                    Ok(merged)
                } else {
                    Ok(items)
                }
            }
            Err(err) => {
                if can_split && looks_like_instance_limit_error(&err) {
                    let mid = start_time + span / 2;
                    let left = fetch_events_chunk_adaptive(calendar_id.clone(), start_time, mid, depth + 1).await?;
                    let right = fetch_events_chunk_adaptive(calendar_id, mid, end_time, depth + 1).await?;
                    let mut merged = left;
                    merged.extend(right);
                    Ok(merged)
                } else {
                    Err(err)
                }
            }
        }
    })
}

#[tauri::command]
pub async fn fetch_calendar_events(
    calendar_id: String,
    start_time: i64,
    end_time: i64,
) -> Result<Vec<CalendarEvent>, String> {
    if end_time <= start_time {
        return Ok(Vec::new());
    }

    let mut chunks: Vec<(i64, i64)> = Vec::new();
    let mut cursor = start_time;
    while cursor < end_time {
        let next = (cursor + MAX_CHUNK_SECONDS).min(end_time);
        chunks.push((cursor, next));
        cursor = next;
    }

    let mut join_set = tokio::task::JoinSet::new();
    for (idx, (chunk_start, chunk_end)) in chunks.into_iter().enumerate() {
        let cal_id = calendar_id.clone();
        join_set.spawn(async move {
            let res = fetch_events_chunk_adaptive(cal_id, chunk_start, chunk_end, 0).await;
            (idx, res)
        });
    }

    let mut ordered_batches: Vec<(usize, Vec<CalendarEvent>)> = Vec::new();
    while let Some(joined) = join_set.join_next().await {
        let (idx, res) = joined.map_err(|e| format!("并发拉取任务异常：{}", e))?;
        ordered_batches.push((idx, res?));
    }
    ordered_batches.sort_by_key(|(idx, _)| *idx);

    let mut all_events: Vec<CalendarEvent> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    for (_, batch) in ordered_batches {
        for ev in batch {
            if ev.status == "cancelled" {
                continue;
            }
            let start_key = ev
                .start_time
                .timestamp
                .as_deref()
                .or(ev.start_time.date.as_deref())
                .unwrap_or("");
            let dedup_key = format!("{}::{}::{}", ev.calendar_id, ev.event_id, start_key);
            if seen.insert(dedup_key) {
                all_events.push(ev);
            }
        }
    }

    Ok(all_events)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreatedEventResult {
    pub event_id: String,
    pub summary: String,
    pub app_link: Option<String>,
    pub meeting_url: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct CreateEventInput {
    pub calendar_id: Option<String>,
    pub summary: String,
    pub description: Option<String>,
    pub location_name: Option<String>,
    pub is_all_day: bool,
    pub start_timestamp: Option<i64>,
    pub end_timestamp: Option<i64>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub timezone: Option<String>,
    pub need_video_meeting: bool,
    pub idempotency_key: Option<String>,
}

fn build_create_event_body(input: &CreateEventInput) -> Result<Value, String> {
    let tz = input
        .timezone
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Asia/Shanghai");

    let (start_obj, end_obj) = if input.is_all_day {
        let s_date = input
            .start_date
            .as_deref()
            .ok_or_else(|| "全天日程缺少开始日期".to_string())?;
        let e_date = input
            .end_date
            .as_deref()
            .ok_or_else(|| "全天日程缺少结束日期".to_string())?;
        (
            serde_json::json!({ "date": s_date }),
            serde_json::json!({ "date": e_date }),
        )
    } else {
        let s_ts = input
            .start_timestamp
            .ok_or_else(|| "日程缺少开始时间戳".to_string())?;
        let e_ts = input
            .end_timestamp
            .ok_or_else(|| "日程缺少结束时间戳".to_string())?;
        if e_ts <= s_ts {
            return Err("日程结束时间必须晚于开始时间".to_string());
        }
        (
            serde_json::json!({ "timestamp": s_ts.to_string(), "timezone": tz }),
            serde_json::json!({ "timestamp": e_ts.to_string(), "timezone": tz }),
        )
    };

    let mut body = serde_json::json!({
        "summary": input.summary.trim(),
        "start_time": start_obj,
        "end_time": end_obj,
        "need_notification": false,
        "free_busy_status": "busy",
        "vchat": {
            "vc_type": if input.need_video_meeting { "vc" } else { "no_meeting" }
        }
    });

    // Timed events default to 10-minute advance reminder; all-day events omit reminders so Feishu
    // uses the user's native all-day default instead of reminding at 23:50 the night before.
    if !input.is_all_day {
        body["reminders"] = serde_json::json!([{ "minutes": 10 }]);
    }

    if let Some(desc) = input.description.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        body["description"] = Value::String(desc.to_string());
    }
    if let Some(loc) = input
        .location_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        body["location"] = serde_json::json!({ "name": loc });
    }

    Ok(body)
}

pub async fn create_primary_event(input: CreateEventInput) -> Result<CreatedEventResult, String> {
    let body = build_create_event_body(&input)?;
    let data_str = body.to_string();
    let idemp_clean = input
        .idempotency_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(50).collect::<String>());

    let target_calendar = input
        .calendar_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("primary");

    let mut args: Vec<&str> = vec![
        "calendar",
        "events",
        "create",
        "--calendar-id",
        target_calendar,
        "--data",
        &data_str,
    ];
    if let Some(ref key) = idemp_clean {
        args.push("--idempotency-key");
        args.push(key.as_str());
    }
    args.extend(["--as", "user", "--format", "json"]);

    let (stdout, _) = run_lark_cli(&args).await?;

    let envelope = parse_cli_json_envelope(&stdout)?;
    let ev = envelope
        .get("data")
        .and_then(|d| d.get("event"))
        .ok_or_else(|| "飞书接口未返回新建日程信息".to_string())?;

    let event_id = ev
        .get("event_id")
        .and_then(|v| v.as_str())
        .ok_or_else(|| "飞书接口未返回 event_id".to_string())?
        .to_string();

    if let Ok(mut guard) = session_created_events().lock() {
        guard.insert(event_id.clone(), target_calendar.to_string());
    }

    let summary = ev
        .get("summary")
        .and_then(|v| v.as_str())
        .unwrap_or(&input.summary)
        .to_string();

    let app_link = ev
        .get("app_link")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let meeting_url = ev
        .get("vchat")
        .and_then(|v| v.get("meeting_url"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    Ok(CreatedEventResult {
        event_id,
        summary,
        app_link,
        meeting_url,
    })
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateEventTimeInput {
    pub calendar_id: String,
    pub event_id: String,
    pub start_timestamp: i64,
    pub end_timestamp: i64,
    pub timezone: Option<String>,
}

pub async fn patch_event_time(input: UpdateEventTimeInput) -> Result<(), String> {
    let cal_id = input.calendar_id.trim();
    let ev_id = input.event_id.trim();
    if cal_id.is_empty() || ev_id.is_empty() {
        return Err("缺少有效的日历或日程 ID".to_string());
    }
    if input.end_timestamp <= input.start_timestamp {
        return Err("日程结束时间必须晚于开始时间".to_string());
    }
    let tz = input
        .timezone
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("Asia/Shanghai");

    let body = serde_json::json!({
        "start_time": {
            "timestamp": input.start_timestamp.to_string(),
            "timezone": tz
        },
        "end_time": {
            "timestamp": input.end_timestamp.to_string(),
            "timezone": tz
        },
        "need_notification": false
    });
    let data_str = body.to_string();

    let (stdout, _) = run_lark_cli(&[
        "calendar",
        "events",
        "patch",
        "--calendar-id",
        cal_id,
        "--event-id",
        ev_id,
        "--data",
        &data_str,
        "--as",
        "user",
        "--format",
        "json",
    ])
    .await?;

    let _ = parse_cli_json_envelope(&stdout)?;
    Ok(())
}

#[tauri::command]
pub async fn delete_primary_event(event_id: String) -> Result<(), String> {
    let trimmed = event_id.trim();
    if trimmed.is_empty() {
        return Err("无效的 event_id".to_string());
    }

    let calendar_id = session_created_events()
        .lock()
        .ok()
        .and_then(|guard| guard.get(trimmed).cloned());
    let Some(target_calendar) = calendar_id else {
        return Err("安全拦截：撤回仅允许删除本次由小组件新建的日程".to_string());
    };

    let (stdout, _) = run_lark_cli(&[
        "calendar",
        "events",
        "delete",
        "--calendar-id",
        &target_calendar,
        "--event-id",
        trimmed,
        "--need-notification",
        "false",
        "--as",
        "user",
        "--format",
        "json",
    ])
    .await?;

    let _ = parse_cli_json_envelope(&stdout)?;
    if let Ok(mut guard) = session_created_events().lock() {
        guard.remove(trimmed);
    }
    Ok(())
}

#[allow(dead_code)]
fn _is_existing_file(path: &Path) -> bool {
    path.is_file()
}

#[cfg(test)]
mod tests {
    use super::{
        build_create_event_body, looks_like_instance_limit_error, session_created_events,
        CreateEventInput,
    };

    #[test]
    fn test_limit_error_detection() {
        assert!(looks_like_instance_limit_error("event count exceeds 1000 limit"));
        assert!(looks_like_instance_limit_error("日程实例数量超过上限"));
        assert!(!looks_like_instance_limit_error("network timeout"));
    }

    #[test]
    fn test_session_ownership_guard() {
        let mut guard = session_created_events().lock().unwrap();
        assert!(!guard.contains_key("arbitrary_foreign_event_id"));
        guard.insert("test_owned_evt".to_string(), "cal_secondary".to_string());
        assert_eq!(
            guard.get("test_owned_evt").map(String::as_str),
            Some("cal_secondary")
        );
        guard.remove("test_owned_evt");
    }

    #[test]
    fn test_build_create_event_body_all_day_and_timed() {
        let all_day = build_create_event_body(&CreateEventInput {
            calendar_id: Some("primary".to_string()),
            summary: "年假".to_string(),
            description: None,
            location_name: None,
            is_all_day: true,
            start_timestamp: None,
            end_timestamp: None,
            start_date: Some("2026-12-16".to_string()),
            end_date: Some("2026-12-17".to_string()),
            timezone: Some("Asia/Shanghai".to_string()),
            need_video_meeting: false,
            idempotency_key: None,
        })
        .expect("all-day payload should build");
        assert_eq!(all_day["start_time"]["date"], "2026-12-16");
        assert_eq!(all_day["end_time"]["date"], "2026-12-17");
        assert!(all_day.get("reminders").is_none());

        let timed = build_create_event_body(&CreateEventInput {
            calendar_id: Some("primary".to_string()),
            summary: "对齐".to_string(),
            description: None,
            location_name: None,
            is_all_day: false,
            start_timestamp: Some(1_797_300_000),
            end_timestamp: Some(1_797_303_600),
            start_date: None,
            end_date: None,
            timezone: Some("Asia/Shanghai".to_string()),
            need_video_meeting: true,
            idempotency_key: None,
        })
        .expect("timed payload should build");
        assert_eq!(timed["reminders"][0]["minutes"], 10);
        assert_eq!(timed["vchat"]["vc_type"], "vc");
    }
}
