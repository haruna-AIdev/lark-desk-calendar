use crate::lark_cli::{
    create_primary_event, patch_event_time, CreateEventInput, UpdateEventTimeInput,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

const MAX_BATCH_EVENTS: usize = 10;

#[derive(Debug, Clone, Deserialize)]
pub struct QuickAddLlmConfig {
    pub base_url: String,
    pub api_key: String,
    pub model: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct QuickAddRequest {
    pub prompt: String,
    pub now_iso: String,
    pub timezone: String,
    pub calendar_context: String,
    pub idempotency_key: Option<String>,
    pub llm: QuickAddLlmConfig,
}

#[derive(Debug, Clone, Serialize)]
pub struct QuickAddOutcome {
    pub event_id: String,
    pub summary: String,
    pub display_time: String,
    pub is_all_day: bool,
    pub start_iso: String,
    pub end_iso: String,
    pub app_link: Option<String>,
    pub meeting_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct QuickAddFailedItem {
    pub summary: String,
    pub display_time: String,
    pub error: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct QuickAddBatchOutcome {
    pub created: Vec<QuickAddOutcome>,
    pub failed: Vec<QuickAddFailedItem>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ManualCreateEventRequest {
    pub calendar_id: Option<String>,
    pub summary: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub is_all_day: bool,
    pub start_iso: Option<String>,
    pub end_iso: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub timezone: String,
    #[serde(default)]
    pub need_video_meeting: bool,
    pub idempotency_key: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct ParsedLlmEvent {
    summary: String,
    #[serde(default)]
    is_all_day: bool,
    start_iso: Option<String>,
    end_iso: Option<String>,
    start_date: Option<String>,
    end_date: Option<String>,
    #[serde(default)]
    description: String,
    #[serde(default)]
    location: String,
    #[serde(default)]
    need_video_meeting: bool,
}

#[derive(Debug, Clone)]
struct ValidatedLlmEvent {
    summary: String,
    description: String,
    location: String,
    is_all_day: bool,
    start_timestamp: Option<i64>,
    end_timestamp: Option<i64>,
    start_iso_out: String,
    end_iso_out: String,
    display_time: String,
    need_video_meeting: bool,
}

#[derive(Debug, Clone)]
struct ParsedUrl {
    https: bool,
    host: String,
    port: u16,
    path_and_query: String,
}

impl ParsedUrl {
    fn cred_host_key(&self) -> String {
        format!("{}:{}", self.host.to_ascii_lowercase(), self.port)
    }
}

fn is_loopback_host(host: &str) -> bool {
    let lower = host.trim().to_ascii_lowercase();
    lower == "localhost" || lower == "127.0.0.1" || lower == "[::1]" || lower == "::1"
}

fn parse_http_url(raw: &str) -> Result<ParsedUrl, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    let (https, rest) = if let Some(r) = trimmed.strip_prefix("https://") {
        (true, r)
    } else if let Some(r) = trimmed.strip_prefix("http://") {
        (false, r)
    } else {
        return Err("API 地址必须以 https:// 开头（仅本机 Ollama/localhost 允许 http://）".to_string());
    };

    let (authority, path_part) = match rest.find('/') {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, ""),
    };

    if authority.is_empty() {
        return Err("API 地址缺少主机名".to_string());
    }
    if authority.contains('@') {
        return Err("API 地址不支持内嵌账号密码".to_string());
    }

    let (host, port) = if authority.starts_with('[') {
        // IPv6 literal like [::1]:11434
        let close = authority
            .find(']')
            .ok_or_else(|| "API 地址 IPv6 格式无效".to_string())?;
        let h = &authority[..=close];
        let rem = &authority[close + 1..];
        let p = if let Some(p_str) = rem.strip_prefix(':') {
            p_str
                .parse::<u16>()
                .map_err(|_| format!("API 地址端口号无效：{}", p_str))?
        } else if rem.is_empty() {
            if https { 443 } else { 80 }
        } else {
            return Err("API 地址主机格式无效".to_string());
        };
        (h.to_string(), p)
    } else if let Some(colon) = authority.rfind(':') {
        let h = &authority[..colon];
        let p_str = &authority[colon + 1..];
        let p = p_str
            .parse::<u16>()
            .map_err(|_| format!("API 地址端口号无效：{}", p_str))?;
        (h.to_string(), p)
    } else {
        (authority.to_string(), if https { 443 } else { 80 })
    };

    if host.is_empty() {
        return Err("API 地址缺少主机名".to_string());
    }

    if !https && !is_loopback_host(&host) {
        return Err(
            "远程模型接口必须使用 https:// 加密连接（仅本机 Ollama/localhost 允许 http://）"
                .to_string(),
        );
    }

    let full_path = if path_part.ends_with("/chat/completions") {
        path_part.to_string()
    } else if path_part.is_empty() {
        "/v1/chat/completions".to_string()
    } else {
        format!("{}/chat/completions", path_part.trim_end_matches('/'))
    };

    Ok(ParsedUrl {
        https,
        host,
        port,
        path_and_query: full_path,
    })
}

// ============================================================================
// Windows Credential Manager — per-host encrypted storage for AI API keys
// ============================================================================

#[cfg(windows)]
mod cred_store {
    use windows_sys::Win32::Security::Credentials::{
        CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE,
        CRED_TYPE_GENERIC,
    };

    fn to_wide_null(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn target_name(host_key: &str) -> String {
        format!("LarkDeskCalendar/ai_key/{}", host_key)
    }

    pub fn write_key(host_key: &str, api_key: &str) -> Result<(), String> {
        let trimmed = api_key.trim();
        if trimmed.is_empty() {
            return delete_key(host_key);
        }

        let mut target_w = to_wide_null(&target_name(host_key));
        let mut user_w = to_wide_null(host_key);
        let mut blob: Vec<u8> = trimmed.as_bytes().to_vec();

        let cred = CREDENTIALW {
            Flags: 0,
            Type: CRED_TYPE_GENERIC,
            TargetName: target_w.as_mut_ptr(),
            Comment: std::ptr::null_mut(),
            LastWritten: windows_sys::Win32::Foundation::FILETIME {
                dwLowDateTime: 0,
                dwHighDateTime: 0,
            },
            CredentialBlobSize: blob.len() as u32,
            CredentialBlob: blob.as_mut_ptr(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            AttributeCount: 0,
            Attributes: std::ptr::null_mut(),
            TargetAlias: std::ptr::null_mut(),
            UserName: user_w.as_mut_ptr(),
        };

        let ok = unsafe { CredWriteW(&cred, 0) };
        // Wipe key buffer in memory
        blob.fill(0);
        if ok == 0 {
            return Err("写入 Windows 凭据管理器失败".to_string());
        }
        Ok(())
    }

    pub fn read_key(host_key: &str) -> Result<Option<String>, String> {
        let target_w = to_wide_null(&target_name(host_key));
        let mut cred_ptr: *mut CREDENTIALW = std::ptr::null_mut();
        let ok = unsafe { CredReadW(target_w.as_ptr(), CRED_TYPE_GENERIC, 0, &mut cred_ptr) };
        if ok == 0 || cred_ptr.is_null() {
            return Ok(None);
        }

        let value = unsafe {
            let cred = &*cred_ptr;
            let result = if cred.CredentialBlob.is_null() || cred.CredentialBlobSize == 0 {
                None
            } else {
                let slice =
                    std::slice::from_raw_parts(cred.CredentialBlob, cred.CredentialBlobSize as usize);
                String::from_utf8(slice.to_vec()).ok()
            };
            CredFree(cred_ptr as *const _);
            result
        };

        Ok(value)
    }

    pub fn delete_key(host_key: &str) -> Result<(), String> {
        let target_w = to_wide_null(&target_name(host_key));
        unsafe {
            let _ = CredDeleteW(target_w.as_ptr(), CRED_TYPE_GENERIC, 0);
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod cred_store {
    pub fn write_key(_host_key: &str, _api_key: &str) -> Result<(), String> {
        Ok(())
    }
    pub fn read_key(_host_key: &str) -> Result<Option<String>, String> {
        Ok(None)
    }
    pub fn delete_key(_host_key: &str) -> Result<(), String> {
        Ok(())
    }
}

#[tauri::command]
pub fn save_ai_api_key(base_url: String, api_key: String) -> Result<(), String> {
    let url_info = parse_http_url(&base_url)?;
    cred_store::write_key(&url_info.cred_host_key(), &api_key)
}

#[tauri::command]
pub fn load_ai_api_key(base_url: String) -> Result<String, String> {
    let Ok(url_info) = parse_http_url(&base_url) else {
        return Ok(String::new());
    };
    Ok(cred_store::read_key(&url_info.cred_host_key())?.unwrap_or_default())
}

#[tauri::command]
pub fn delete_ai_api_key(base_url: String) -> Result<(), String> {
    let Ok(url_info) = parse_http_url(&base_url) else {
        return Ok(());
    };
    cred_store::delete_key(&url_info.cred_host_key())
}

#[cfg(windows)]
fn http_post_json(
    url_info: &ParsedUrl,
    api_key: &str,
    body_json: &str,
) -> Result<(u32, String), String> {
    use windows_sys::Win32::Networking::WinHttp::{
        WinHttpCloseHandle, WinHttpConnect, WinHttpOpen, WinHttpOpenRequest,
        WinHttpQueryDataAvailable, WinHttpQueryHeaders, WinHttpReadData, WinHttpReceiveResponse,
        WinHttpSendRequest, WinHttpSetTimeouts, WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
        WINHTTP_FLAG_SECURE, WINHTTP_QUERY_FLAG_NUMBER, WINHTTP_QUERY_STATUS_CODE,
    };

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    unsafe {
        let agent = to_wide("LarkDeskCalendar/1.0");
        let session = WinHttpOpen(
            agent.as_ptr(),
            WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
            std::ptr::null(),
            std::ptr::null(),
            0,
        );
        if session.is_null() {
            return Err("初始化 Windows HTTP 会话失败".to_string());
        }

        let _ = WinHttpSetTimeouts(session, 8000, 10000, 15000, 45000);

        let host_w = to_wide(&url_info.host);
        let connect = WinHttpConnect(session, host_w.as_ptr(), url_info.port, 0);
        if connect.is_null() {
            WinHttpCloseHandle(session);
            return Err(format!("无法连接到 API 主机：{}", url_info.host));
        }

        let verb_w = to_wide("POST");
        let path_w = to_wide(&url_info.path_and_query);
        let flags = if url_info.https {
            WINHTTP_FLAG_SECURE
        } else {
            0
        };
        let request = WinHttpOpenRequest(
            connect,
            verb_w.as_ptr(),
            path_w.as_ptr(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            flags,
        );
        if request.is_null() {
            WinHttpCloseHandle(connect);
            WinHttpCloseHandle(session);
            return Err("创建 HTTP 请求失败".to_string());
        }

        let mut headers = String::from("Content-Type: application/json\r\n");
        let key_trimmed = api_key.trim();
        if !key_trimmed.is_empty() {
            headers.push_str(&format!("Authorization: Bearer {}\r\n", key_trimmed));
        }
        let headers_w = to_wide(&headers);
        let body_bytes = body_json.as_bytes();

        let sent = WinHttpSendRequest(
            request,
            headers_w.as_ptr(),
            (headers_w.len() - 1) as u32,
            body_bytes.as_ptr() as *const _,
            body_bytes.len() as u32,
            body_bytes.len() as u32,
            0,
        );
        if sent == 0 {
            WinHttpCloseHandle(request);
            WinHttpCloseHandle(connect);
            WinHttpCloseHandle(session);
            return Err("发送模型请求失败，请检查网络、代理或本地 Ollama 是否已启动".to_string());
        }

        if WinHttpReceiveResponse(request, std::ptr::null_mut()) == 0 {
            WinHttpCloseHandle(request);
            WinHttpCloseHandle(connect);
            WinHttpCloseHandle(session);
            return Err("等待模型响应超时或连接中断".to_string());
        }

        let mut status_code: u32 = 0;
        let mut status_size: u32 = std::mem::size_of::<u32>() as u32;
        let _ = WinHttpQueryHeaders(
            request,
            WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
            std::ptr::null(),
            &mut status_code as *mut u32 as *mut _,
            &mut status_size,
            std::ptr::null_mut(),
        );

        let mut response_bytes: Vec<u8> = Vec::new();
        loop {
            let mut avail: u32 = 0;
            if WinHttpQueryDataAvailable(request, &mut avail) == 0 || avail == 0 {
                break;
            }
            let mut chunk = vec![0u8; avail as usize];
            let mut read: u32 = 0;
            if WinHttpReadData(request, chunk.as_mut_ptr() as *mut _, avail, &mut read) == 0 {
                break;
            }
            if read == 0 {
                break;
            }
            response_bytes.extend_from_slice(&chunk[..read as usize]);
            if response_bytes.len() > 2 * 1024 * 1024 {
                break;
            }
        }

        WinHttpCloseHandle(request);
        WinHttpCloseHandle(connect);
        WinHttpCloseHandle(session);

        let text = String::from_utf8_lossy(&response_bytes).to_string();
        Ok((status_code, text))
    }
}

#[cfg(not(windows))]
fn http_post_json(
    _url_info: &ParsedUrl,
    _api_key: &str,
    _body_json: &str,
) -> Result<(u32, String), String> {
    Err("当前平台暂未实现原生 HTTP 请求".to_string())
}

// ============================================================================
// Strict zero-panic Gregorian date & ISO-8601 validation + deterministic labels
// ============================================================================

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct WallDateTime {
    year: i32,
    month: u32,
    day: u32,
    hour: u32,
    minute: u32,
    second: u32,
    unix_days: i64,
}

fn is_leap_year(year: i32) -> bool {
    (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0)
}

fn days_in_month(year: i32, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => if is_leap_year(year) { 29 } else { 28 },
        _ => 0,
    }
}

fn civil_to_unix_days(year: i32, month: u32, day: u32) -> i64 {
    let y = year as i64 - if month <= 2 { 1 } else { 0 };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = (y - era * 400) as u64;
    let m = month as u64;
    let d = day as u64;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe as i64 - 719468
}

fn weekday_zh(unix_days: i64) -> &'static str {
    // 1970-01-01 (day 0) was Thursday (index 4 where 0=Sun..6=Sat)
    let w = ((unix_days + 4).rem_euclid(7)) as usize;
    const NAMES: [&str; 7] = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
    NAMES[w]
}

fn parse_date_strict(date_str: &str) -> Result<WallDateTime, String> {
    let s = date_str.trim();
    if !s.is_ascii() || s.len() != 10 {
        return Err(format!("日期格式不合法（需为 YYYY-MM-DD）：{}", s));
    }
    let b = s.as_bytes();
    if b[4] != b'-' || b[7] != b'-' {
        return Err(format!("日期格式不合法（需为 YYYY-MM-DD）：{}", s));
    }
    let year: i32 = s[0..4].parse().map_err(|_| format!("年份无效：{}", s))?;
    let month: u32 = s[5..7].parse().map_err(|_| format!("月份无效：{}", s))?;
    let day: u32 = s[8..10].parse().map_err(|_| format!("日期无效：{}", s))?;

    if !(1970..=2100).contains(&year) || !(1..=12).contains(&month) {
        return Err(format!("日期超出合理范围：{}", s));
    }
    let max_d = days_in_month(year, month);
    if day == 0 || day > max_d {
        return Err(format!("不存在该公历日期：{}", s));
    }

    Ok(WallDateTime {
        year,
        month,
        day,
        hour: 0,
        minute: 0,
        second: 0,
        unix_days: civil_to_unix_days(year, month, day),
    })
}

/// Strictly parse an ASCII ISO-8601 timestamp with explicit timezone offset (`Z` or `±HH:MM`).
/// Never panics on non-ASCII / Chinese strings and rejects nonexistent dates or missing timezones.
fn parse_iso8601_strict(iso: &str) -> Result<(i64, WallDateTime), String> {
    let s = iso.trim();
    if !s.is_ascii() {
        return Err(format!("模型返回了非标准时间格式（含中文或特殊字符）：{}", s));
    }
    if s.len() < 20 {
        return Err(format!("模型返回的时间不完整或缺少时区：{}", s));
    }

    let b = s.as_bytes();
    if b[4] != b'-' || b[7] != b'-' || (b[10] != b'T' && b[10] != b't') || b[13] != b':' || b[16] != b':' {
        return Err(format!("时间格式不合法（需为 ISO-8601）：{}", s));
    }

    let year: i32 = s[0..4].parse().map_err(|_| format!("年份无效：{}", s))?;
    let month: u32 = s[5..7].parse().map_err(|_| format!("月份无效：{}", s))?;
    let day: u32 = s[8..10].parse().map_err(|_| format!("日期无效：{}", s))?;
    let hour: u32 = s[11..13].parse().map_err(|_| format!("小时无效：{}", s))?;
    let minute: u32 = s[14..16].parse().map_err(|_| format!("分钟无效：{}", s))?;
    let second: u32 = s[17..19].parse().map_err(|_| format!("秒数无效：{}", s))?;

    if !(1970..=2100).contains(&year) || !(1..=12).contains(&month) {
        return Err(format!("日期超出合理范围：{}", s));
    }
    let max_d = days_in_month(year, month);
    if day == 0 || day > max_d {
        return Err(format!("不存在该公历日期：{}", s));
    }
    if hour > 23 || minute > 59 || second > 59 {
        return Err(format!("时分秒超出有效范围：{}", s));
    }

    let mut tz_part = &s[19..];
    // Optional fractional seconds like `.000`
    if let Some(after_dot) = tz_part.strip_prefix('.') {
        let digits = after_dot.bytes().take_while(|c| c.is_ascii_digit()).count();
        if digits == 0 {
            return Err(format!("小数秒格式无效：{}", s));
        }
        tz_part = &after_dot[digits..];
    }

    let offset_secs: i64 = if tz_part == "Z" || tz_part == "z" {
        0
    } else if tz_part.len() == 6 && (tz_part.starts_with('+') || tz_part.starts_with('-')) {
        let tb = tz_part.as_bytes();
        if tb[3] != b':' {
            return Err(format!("时区偏移格式无效：{}", s));
        }
        let sign: i64 = if tb[0] == b'-' { -1 } else { 1 };
        let oh: i64 = tz_part[1..3].parse().map_err(|_| format!("时区小时无效：{}", s))?;
        let om: i64 = tz_part[4..6].parse().map_err(|_| format!("时区分钟无效：{}", s))?;
        if oh > 14 || om > 59 {
            return Err(format!("时区偏移超出范围：{}", s));
        }
        sign * (oh * 3600 + om * 60)
    } else {
        return Err(format!("模型返回的时间缺少有效时区偏移（如 +08:00）：{}", s));
    };

    let unix_days = civil_to_unix_days(year, month, day);
    let local_secs = unix_days * 86400 + (hour as i64) * 3600 + (minute as i64) * 60 + (second as i64);
    let wall = WallDateTime {
        year,
        month,
        day,
        hour,
        minute,
        second,
        unix_days,
    };

    Ok((local_secs - offset_secs, wall))
}

fn format_verified_display_time(start: WallDateTime, end: WallDateTime, is_all_day: bool) -> String {
    if is_all_day {
        if end.unix_days <= start.unix_days + 1 {
            format!("{}月{}日 ({}) 全天", start.month, start.day, weekday_zh(start.unix_days))
        } else {
            format!(
                "{}月{}日 ({}) 起共 {} 天",
                start.month,
                start.day,
                weekday_zh(start.unix_days),
                end.unix_days - start.unix_days
            )
        }
    } else if start.unix_days == end.unix_days {
        format!(
            "{}月{}日 ({}) {:02}:{:02} - {:02}:{:02}",
            start.month,
            start.day,
            weekday_zh(start.unix_days),
            start.hour,
            start.minute,
            end.hour,
            end.minute
        )
    } else {
        format!(
            "{}月{}日 {:02}:{:02} - {}月{}日 {:02}:{:02}",
            start.month, start.day, start.hour, start.minute, end.month, end.day, end.hour, end.minute
        )
    }
}

fn extract_json_value(content: &str) -> Result<Value, String> {
    let trimmed = content.trim();

    // 1. Check fenced markdown code block(s) (e.g. ```json ... ```)
    let mut search_from = 0usize;
    while let Some(open_rel) = trimmed[search_from..].find("```") {
        let after_ticks = search_from + open_rel + 3;
        if let Some(newline_rel) = trimmed[after_ticks..].find('\n') {
            let body_start = after_ticks + newline_rel + 1;
            if let Some(close_rel) = trimmed[body_start..].find("```") {
                let candidate = trimmed[body_start..body_start + close_rel].trim();
                if let Ok(val) = serde_json::from_str::<Value>(candidate) {
                    return Ok(val);
                }
                search_from = body_start + close_rel + 3;
                continue;
            }
        }
        break;
    }

    // 2. Direct full-string JSON parse
    if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
        return Ok(val);
    }

    // 3. Scan `{` / `[` boundaries with streaming Value deserialization so leading prose like `[提示]`
    //    or trailing explanatory text after the JSON payload never breaks extraction.
    for (idx, ch) in trimmed.char_indices() {
        if ch != '{' && ch != '[' {
            continue;
        }
        let mut de = serde_json::Deserializer::from_str(&trimmed[idx..]);
        if let Ok(val) = Value::deserialize(&mut de) {
            let looks_like_event_payload = match &val {
                Value::Object(map) => map.contains_key("events") || map.contains_key("summary"),
                Value::Array(arr) => arr.iter().all(|v| v.is_object()),
                _ => false,
            };
            if looks_like_event_payload {
                return Ok(val);
            }
        }
    }

    Err(format!("模型返回内容不含合法 JSON：{}", trimmed))
}

/// Accept `{ "events": [...] }`, a bare JSON array `[...]`, or a legacy single-event object `{ "summary": ... }`.
fn parse_llm_events_json(content: &str) -> Result<Vec<ParsedLlmEvent>, String> {
    let val = extract_json_value(content)?;

    let events: Vec<ParsedLlmEvent> = match val {
        Value::Object(ref map) if map.contains_key("events") => {
            let arr = map
                .get("events")
                .filter(|v| v.is_array())
                .ok_or_else(|| "模型返回的 events 字段不是数组".to_string())?;
            serde_json::from_value(arr.clone())
                .map_err(|e| format!("解析日程列表 JSON 失败：{}", e))?
        }
        Value::Array(_) => serde_json::from_value(val)
            .map_err(|e| format!("解析日程数组 JSON 失败：{}", e))?,
        Value::Object(ref map) if map.contains_key("summary") => {
            let single: ParsedLlmEvent = serde_json::from_value(val)
                .map_err(|e| format!("解析日程 JSON 失败：{}", e))?;
            vec![single]
        }
        _ => {
            return Err("模型返回 JSON 缺少有效的 events 数组或日程字段".to_string());
        }
    };

    if events.is_empty() {
        return Err("未能识别出任何有效日程，请补充时间或事项说明".to_string());
    }
    if events.len() > MAX_BATCH_EVENTS {
        return Err(format!(
            "单次快录最多支持同时添加 {} 条日程，请分批输入",
            MAX_BATCH_EVENTS
        ));
    }

    Ok(events)
}

fn format_item_prefix(idx: usize, summary: &str) -> String {
    let trimmed = summary.trim();
    if trimmed.is_empty() {
        format!("第 {} 条日程", idx + 1)
    } else {
        format!("第 {} 条日程「{}」", idx + 1, trimmed)
    }
}

fn validate_llm_events(parsed_events: Vec<ParsedLlmEvent>) -> Result<Vec<ValidatedLlmEvent>, String> {
    let mut validated = Vec::with_capacity(parsed_events.len());

    for (idx, parsed) in parsed_events.into_iter().enumerate() {
        let summary = parsed.summary.trim().to_string();
        if summary.is_empty() {
            return Err(format!("第 {} 条日程缺少标题，请补充说明", idx + 1));
        }
        let prefix = format_item_prefix(idx, &summary);

        let (start_ts, end_ts, start_iso_out, end_iso_out, display_time) = if parsed.is_all_day {
            let s_date = parsed
                .start_date
                .as_deref()
                .ok_or_else(|| format!("{}为全天日程但缺少开始日期，请补充说明", prefix))?;
            let e_date = parsed
                .end_date
                .as_deref()
                .ok_or_else(|| format!("{}为全天日程但缺少结束日期，请补充说明", prefix))?;
            let s_wall = parse_date_strict(s_date).map_err(|e| format!("{}：{}", prefix, e))?;
            let e_wall = parse_date_strict(e_date).map_err(|e| format!("{}：{}", prefix, e))?;
            if e_wall.unix_days <= s_wall.unix_days {
                return Err(format!(
                    "{}全天结束日期早于或等于开始日期，已取消写入，请重试",
                    prefix
                ));
            }
            (
                None,
                None,
                s_date.trim().to_string(),
                e_date.trim().to_string(),
                format_verified_display_time(s_wall, e_wall, true),
            )
        } else {
            let s_iso = parsed
                .start_iso
                .as_deref()
                .ok_or_else(|| format!("{}缺少开始时间，请补充说明", prefix))?;
            let e_iso = parsed
                .end_iso
                .as_deref()
                .ok_or_else(|| format!("{}缺少结束时间，请补充说明", prefix))?;
            let (s, s_wall) = parse_iso8601_strict(s_iso).map_err(|e| format!("{}：{}", prefix, e))?;
            let (e, e_wall) = parse_iso8601_strict(e_iso).map_err(|e| format!("{}：{}", prefix, e))?;
            if e <= s {
                return Err(format!(
                    "{}结束时间早于或等于开始时间，为避免写错已取消写入，请换种说法重试",
                    prefix
                ));
            }
            (
                Some(s),
                Some(e),
                s_iso.trim().to_string(),
                e_iso.trim().to_string(),
                format_verified_display_time(s_wall, e_wall, false),
            )
        };

        validated.push(ValidatedLlmEvent {
            summary,
            description: parsed.description,
            location: parsed.location,
            is_all_day: parsed.is_all_day,
            start_timestamp: start_ts,
            end_timestamp: end_ts,
            start_iso_out,
            end_iso_out,
            display_time,
            need_video_meeting: parsed.need_video_meeting,
        });
    }

    Ok(validated)
}

/// Derive a deterministic <= 50-char idempotency key per batch element so retries don't duplicate
/// items while distinct items in the same batch never collide in Feishu.
fn derive_batch_idempotency_key(base: Option<&str>, idx: usize) -> Option<String> {
    let clean = base.map(str::trim).filter(|s| !s.is_empty())?;
    let prefix: String = clean.chars().take(44).collect();
    Some(format!("{}_{}", prefix, idx))
}

fn resolve_effective_api_key(url_info: &ParsedUrl, provided: &str) -> Result<String, String> {
    let trimmed = provided.trim();
    if !trimmed.is_empty() {
        return Ok(trimmed.to_string());
    }
    Ok(cred_store::read_key(&url_info.cred_host_key())?.unwrap_or_default())
}

#[tauri::command]
pub async fn test_llm_connection(llm: QuickAddLlmConfig) -> Result<String, String> {
    let url_info = parse_http_url(&llm.base_url)?;
    if llm.model.trim().is_empty() {
        return Err("请先填写模型名称（例如 gpt-4o-mini / deepseek-chat / qwen2.5:7b）".to_string());
    }
    let api_key = resolve_effective_api_key(&url_info, &llm.api_key)?;
    if api_key.is_empty() && !is_loopback_host(&url_info.host) {
        return Err(format!("请先填写 {} 的 API Key", url_info.host));
    }

    let payload = serde_json::json!({
        "model": llm.model.trim(),
        "messages": [
            { "role": "user", "content": "Reply with OK only." }
        ],
        "max_tokens": 8,
        "temperature": 0
    })
    .to_string();

    let host_label = url_info.host.clone();
    let (status, text) =
        tokio::task::spawn_blocking(move || http_post_json(&url_info, &api_key, &payload))
            .await
            .map_err(|e| format!("网络线程异常：{}", e))??;

    if status < 200 || status >= 300 {
        return Err(format!(
            "接口 {} 返回 HTTP {}：{}",
            host_label,
            status,
            &text.chars().take(220).collect::<String>()
        ));
    }

    Ok(format!("连接成功（{} 响应正常）", host_label))
}

#[tauri::command]
pub async fn quick_add_event_with_llm(req: QuickAddRequest) -> Result<QuickAddBatchOutcome, String> {
    let user_text = req.prompt.trim();
    if user_text.is_empty() {
        return Err("请输入日程安排内容".to_string());
    }
    if req.llm.model.trim().is_empty() {
        return Err("尚未配置模型名称".to_string());
    }

    let url_info = parse_http_url(&req.llm.base_url)?;
    let api_key = resolve_effective_api_key(&url_info, &req.llm.api_key)?;
    if api_key.is_empty() && !is_loopback_host(&url_info.host) {
        return Err(format!("尚未填写 {} 的 API Key，请先在快录设置中保存", url_info.host));
    }

    let system_prompt = format!(
        "你是一个严谨的飞书个人日历解析助手。将用户的中文或英文自然语言（通常来自连续语音输入法口述，容忍少量同音错字）解析为日程 JSON 列表。\n\
当前本地时间：{now}\n\
当前时区：{tz}\n\
未来14天日期对照表（务必严格查表，禁止心算推错星期）：\n\
{cal_ctx}\n\n\
重要解析规则：\n\
1. 用户的输入可能包含 1 条或多条日程（例如一连串列出几个不同时间点的会议、待办、健身等），必须把提及的**每一条**都完整提取到 `events` 数组中，按时间或提及顺序排列，绝不能只保留第一条而丢弃后面的日程；单次最多 10 条。\n\
2. 跨分句日期继承：若多个时间点共享前面提到的日期（例如「明天上午10点开会，下午3点评审，晚上8点健身」或「周四上午A，下午B，后天上午C」），同一天内的后续分句必须继承前一个分句的日期；直到出现新的日期词（如「后天」「周五」「下周一」），再切换到新日期。\n\
3. 禁止擅自展开重复日程：只有用户明确列出多件日程/多个时间点时才拆分为多条；若用户只说一条带周期规律的安排（例如「每天10点站会」），仅提取最近将发生的那 1 条，不要展开成多天大量日程。\n\
4. 如果用户提到「视频会/线上会/飞书会/腾讯会/开会/对齐/拉会/面试」，need_video_meeting 设为 true，否则设为 false。\n\n\
输出规则（只输出纯 JSON 对象，不要 markdown 代码块，不要任何多余解释）：\n\
{{\n\
  \"events\": [\n\
    {{\n\
      \"summary\": \"简洁准确的日程标题\",\n\
      \"is_all_day\": false,\n\
      \"start_iso\": \"YYYY-MM-DDTHH:MM:00+08:00（非全天必填，必须严格使用英文数字与当前时区偏移）\",\n\
      \"end_iso\": \"YYYY-MM-DDTHH:MM:00+08:00（必须晚于 start_iso；未提时长默认开始后1小时；上午默认10:00-11:00，下午默认15:00-16:00，晚上默认20:00-21:00）\",\n\
      \"start_date\": \"YYYY-MM-DD（仅全天日程填）\",\n\
      \"end_date\": \"YYYY-MM-DD（仅全天日程填，为结束日的次日，如单日全天2026-12-10则填2026-12-11）\",\n\
      \"description\": \"补充备注（没有则空字符串）\",\n\
      \"location\": \"地点（没有则空字符串）\",\n\
      \"need_video_meeting\": false\n\
    }}\n\
  ]\n\
}}",
        now = req.now_iso,
        tz = req.timezone,
        cal_ctx = req.calendar_context
    );

    let payload = serde_json::json!({
        "model": req.llm.model.trim(),
        "messages": [
            { "role": "system", "content": system_prompt },
            { "role": "user", "content": user_text }
        ],
        "temperature": 0.1
    })
    .to_string();

    let (status, resp_text) =
        tokio::task::spawn_blocking(move || http_post_json(&url_info, &api_key, &payload))
            .await
            .map_err(|e| format!("模型请求线程异常：{}", e))??;

    if status < 200 || status >= 300 {
        return Err(format!(
            "模型接口报错（HTTP {}）：{}",
            status,
            resp_text.chars().take(240).collect::<String>()
        ));
    }

    let resp_val: Value =
        serde_json::from_str(&resp_text).map_err(|e| format!("解析模型响应失败：{}", e))?;

    let content = resp_val
        .get("choices")
        .and_then(|c| c.get(0))
        .and_then(|c| c.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|v| v.as_str())
        .ok_or_else(|| "模型返回格式异常（缺少 choices[0].message.content）".to_string())?;

    let parsed_events = parse_llm_events_json(content)?;
    let validated_events = validate_llm_events(parsed_events)?;

    let mut created_outcomes: Vec<QuickAddOutcome> = Vec::with_capacity(validated_events.len());
    let mut failed_items: Vec<QuickAddFailedItem> = Vec::new();

    for (idx, ev) in validated_events.into_iter().enumerate() {
        let item_summary = ev.summary.clone();
        let item_display_time = ev.display_time.clone();
        let item_is_all_day = ev.is_all_day;
        let item_start_iso = ev.start_iso_out.clone();
        let item_end_iso = ev.end_iso_out.clone();

        match create_primary_event(CreateEventInput {
            calendar_id: None,
            summary: ev.summary,
            description: Some(ev.description),
            location_name: Some(ev.location),
            is_all_day: ev.is_all_day,
            start_timestamp: ev.start_timestamp,
            end_timestamp: ev.end_timestamp,
            start_date: if ev.is_all_day {
                Some(item_start_iso.clone())
            } else {
                None
            },
            end_date: if ev.is_all_day {
                Some(item_end_iso.clone())
            } else {
                None
            },
            timezone: Some(req.timezone.clone()),
            need_video_meeting: ev.need_video_meeting,
            idempotency_key: derive_batch_idempotency_key(req.idempotency_key.as_deref(), idx),
        })
        .await
        {
            Ok(created) => {
                created_outcomes.push(QuickAddOutcome {
                    event_id: created.event_id,
                    summary: created.summary,
                    display_time: item_display_time,
                    is_all_day: item_is_all_day,
                    start_iso: item_start_iso,
                    end_iso: item_end_iso,
                    app_link: created.app_link,
                    meeting_url: created.meeting_url,
                });
            }
            Err(err) => {
                failed_items.push(QuickAddFailedItem {
                    summary: item_summary,
                    display_time: item_display_time,
                    error: err,
                });
            }
        }
    }

    if created_outcomes.is_empty() {
        let first_err = failed_items
            .first()
            .map(|f| format!("写入「{}」失败：{}", f.summary, f.error))
            .unwrap_or_else(|| "写入飞书日历失败，请重试".to_string());
        return Err(first_err);
    }

    Ok(QuickAddBatchOutcome {
        created: created_outcomes,
        failed: failed_items,
    })
}

fn validate_manual_event(req: &ManualCreateEventRequest) -> Result<ValidatedLlmEvent, String> {
    let parsed = ParsedLlmEvent {
        summary: req.summary.clone(),
        is_all_day: req.is_all_day,
        start_iso: req.start_iso.clone(),
        end_iso: req.end_iso.clone(),
        start_date: req.start_date.clone(),
        end_date: req.end_date.clone(),
        description: req.description.clone(),
        location: String::new(),
        need_video_meeting: req.need_video_meeting,
    };
    let mut list = validate_llm_events(vec![parsed])?;
    list.pop()
        .ok_or_else(|| "日程参数校验失败".to_string())
}

#[tauri::command]
pub async fn create_manual_event(req: ManualCreateEventRequest) -> Result<QuickAddOutcome, String> {
    let validated = validate_manual_event(&req)?;
    let start_iso_out = validated.start_iso_out.clone();
    let end_iso_out = validated.end_iso_out.clone();
    let display_time = validated.display_time.clone();
    let is_all_day = validated.is_all_day;

    let created = create_primary_event(CreateEventInput {
        calendar_id: req.calendar_id.clone(),
        summary: validated.summary,
        description: Some(validated.description),
        location_name: None,
        is_all_day,
        start_timestamp: validated.start_timestamp,
        end_timestamp: validated.end_timestamp,
        start_date: if is_all_day {
            Some(start_iso_out.clone())
        } else {
            None
        },
        end_date: if is_all_day {
            Some(end_iso_out.clone())
        } else {
            None
        },
        timezone: Some(req.timezone),
        need_video_meeting: validated.need_video_meeting,
        idempotency_key: req.idempotency_key,
    })
    .await?;

    Ok(QuickAddOutcome {
        event_id: created.event_id,
        summary: created.summary,
        display_time,
        is_all_day,
        start_iso: start_iso_out,
        end_iso: end_iso_out,
        app_link: created.app_link,
        meeting_url: created.meeting_url,
    })
}

#[derive(Debug, Clone, Deserialize)]
pub struct UpdateEventTimeRequest {
    pub calendar_id: String,
    pub event_id: String,
    pub start_iso: String,
    pub end_iso: String,
    pub timezone: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct UpdateEventTimeOutcome {
    pub calendar_id: String,
    pub event_id: String,
    pub display_time: String,
}

fn validate_update_event_time(
    req: &UpdateEventTimeRequest,
) -> Result<(i64, i64, String), String> {
    if req.calendar_id.trim().is_empty() || req.event_id.trim().is_empty() {
        return Err("缺少有效的日历或日程 ID".to_string());
    }
    let (s, s_wall) = parse_iso8601_strict(&req.start_iso)?;
    let (e, e_wall) = parse_iso8601_strict(&req.end_iso)?;
    if e <= s {
        return Err("日程结束时间必须晚于开始时间".to_string());
    }
    Ok((s, e, format_verified_display_time(s_wall, e_wall, false)))
}

#[tauri::command]
pub async fn update_event_time(
    req: UpdateEventTimeRequest,
) -> Result<UpdateEventTimeOutcome, String> {
    let (start_ts, end_ts, display_time) = validate_update_event_time(&req)?;
    patch_event_time(UpdateEventTimeInput {
        calendar_id: req.calendar_id.clone(),
        event_id: req.event_id.clone(),
        start_timestamp: start_ts,
        end_timestamp: end_ts,
        timezone: Some(req.timezone),
    })
    .await?;

    Ok(UpdateEventTimeOutcome {
        calendar_id: req.calendar_id,
        event_id: req.event_id,
        display_time,
    })
}

#[cfg(test)]
mod tests {
    use super::{
        derive_batch_idempotency_key, format_verified_display_time, parse_date_strict,
        parse_http_url, parse_iso8601_strict, parse_llm_events_json, validate_llm_events,
        validate_manual_event, validate_update_event_time, ManualCreateEventRequest,
        UpdateEventTimeRequest,
    };

    #[test]
    fn test_iso_parsing_valid_and_deterministic_display() {
        let (s_ts, s_wall) = parse_iso8601_strict("2026-12-10T15:30:00+08:00").unwrap();
        let (e_ts, e_wall) = parse_iso8601_strict("2026-12-10T16:30:00+08:00").unwrap();
        assert_eq!(s_ts, 1796887800);
        assert!(e_ts > s_ts);
        assert_eq!(
            format_verified_display_time(s_wall, e_wall, false),
            "12月10日 (周四) 15:30 - 16:30"
        );
    }

    #[test]
    fn test_iso_parsing_rejects_chinese_invalid_dates_and_missing_tz_without_panic() {
        // Must return Err cleanly without UTF-8 slicing panic
        assert!(parse_iso8601_strict("2026年12月10日 15:30").is_err());
        assert!(parse_iso8601_strict("明天下午三点半到四点半").is_err());
        // Nonexistent Gregorian dates
        assert!(parse_iso8601_strict("2026-02-30T10:00:00+08:00").is_err());
        assert!(parse_iso8601_strict("2026-02-29T10:00:00+08:00").is_err()); // 2026 not leap year
        assert!(parse_iso8601_strict("2024-02-29T10:00:00+08:00").is_ok()); // 2024 is leap year
        // Missing timezone offset
        assert!(parse_iso8601_strict("2026-12-10T15:30:00").is_err());
        // All-day date validation
        assert!(parse_date_strict("2026-02-30").is_err());
        assert!(parse_date_strict("2026-12-10").is_ok());
    }

    #[test]
    fn test_url_parsing_https_enforced_for_remote_http_allowed_for_localhost() {
        let oa = parse_http_url("https://api.openai.com/v1").unwrap();
        assert!(oa.https);
        assert_eq!(oa.host, "api.openai.com");
        assert_eq!(oa.port, 443);
        assert_eq!(oa.path_and_query, "/v1/chat/completions");

        // Remote plain HTTP must be rejected
        assert!(parse_http_url("http://api.openai.com/v1").is_err());
        assert!(parse_http_url("http://example.com/v1").is_err());

        // Local loopback HTTP allowed for Ollama
        let ol = parse_http_url("http://localhost:11434/v1").unwrap();
        assert!(!ol.https);
        assert_eq!(ol.host, "localhost");
        assert_eq!(ol.port, 11434);
        assert!(parse_http_url("http://127.0.0.1:11434/v1").is_ok());
        assert!(parse_http_url("http://[::1]:11434/v1").is_ok());
    }

    #[test]
    fn test_parse_llm_events_supports_wrapper_fences_array_and_single_fallback() {
        let wrapped = r#"好的，[提示] 我已为你提取三条日程：
```json
{
  "events": [
    { "summary": "产品需求评审", "is_all_day": false, "start_iso": "2026-12-14T10:00:00+08:00", "end_iso": "2026-12-14T11:00:00+08:00", "need_video_meeting": true },
    { "summary": "设计师 1-on-1", "is_all_day": false, "start_iso": "2026-12-14T15:30:00+08:00", "end_iso": "2026-12-14T16:30:00+08:00", "need_video_meeting": true },
    { "summary": "健身跑步", "is_all_day": false, "start_iso": "2026-12-14T20:00:00+08:00", "end_iso": "2026-12-14T21:00:00+08:00", "need_video_meeting": false }
  ]
}
```
请确认。"#;
        let parsed = parse_llm_events_json(wrapped).unwrap();
        assert_eq!(parsed.len(), 3);
        assert_eq!(parsed[0].summary, "产品需求评审");
        assert_eq!(parsed[2].summary, "健身跑步");

        let bare_array = r#"[提示] 如下：
[
  { "summary": "早会", "start_iso": "2026-12-14T09:30:00+08:00", "end_iso": "2026-12-14T10:00:00+08:00" },
  { "summary": "发版窗口", "is_all_day": true, "start_date": "2026-12-15", "end_date": "2026-12-16" }
]"#;
        let parsed_arr = parse_llm_events_json(bare_array).unwrap();
        assert_eq!(parsed_arr.len(), 2);
        assert!(parsed_arr[1].is_all_day);

        let single_legacy = r#"{ "summary": "单条日程", "start_iso": "2026-12-14T14:00:00+08:00", "end_iso": "2026-12-14T15:00:00+08:00" }"#;
        let parsed_single = parse_llm_events_json(single_legacy).unwrap();
        assert_eq!(parsed_single.len(), 1);
        assert_eq!(parsed_single[0].summary, "单条日程");
    }

    #[test]
    fn test_parse_llm_events_rejects_empty_and_over_limit() {
        assert!(parse_llm_events_json(r#"{ "events": [] }"#).is_err());

        let eleven = (0..11)
            .map(|i| format!(r#"{{"summary":"事项{}","start_iso":"2026-12-14T10:00:00+08:00","end_iso":"2026-12-14T11:00:00+08:00"}}"#, i))
            .collect::<Vec<_>>()
            .join(",");
        let payload = format!(r#"{{"events":[{}]}}"#, eleven);
        let err = parse_llm_events_json(&payload).unwrap_err();
        assert!(err.contains("10 条"));
    }

    #[test]
    fn test_validate_llm_events_atomic_upfront_rejection() {
        let bad_second = r#"{
          "events": [
            { "summary": "正常会议", "start_iso": "2026-12-14T10:00:00+08:00", "end_iso": "2026-12-14T11:00:00+08:00" },
            { "summary": "时间倒挂的会", "start_iso": "2026-12-14T15:00:00+08:00", "end_iso": "2026-12-14T14:00:00+08:00" }
          ]
        }"#;
        let parsed = parse_llm_events_json(bad_second).unwrap();
        let err = validate_llm_events(parsed).unwrap_err();
        assert!(err.contains("第 2 条日程"));
        assert!(err.contains("时间倒挂的会"));

        let bad_date = r#"{
          "events": [
            { "summary": "正常会议", "start_iso": "2026-12-14T10:00:00+08:00", "end_iso": "2026-12-14T11:00:00+08:00" },
            { "summary": "坏日期", "is_all_day": true, "start_date": "2026-02-30", "end_date": "2026-03-01" }
          ]
        }"#;
        let err2 = validate_llm_events(parse_llm_events_json(bad_date).unwrap()).unwrap_err();
        assert!(err2.contains("第 2 条日程"));
    }

    #[test]
    fn test_derive_batch_idempotency_key_bounds_and_uniqueness() {
        assert_eq!(derive_batch_idempotency_key(None, 0), None);
        assert_eq!(derive_batch_idempotency_key(Some("   "), 0), None);

        let k0 = derive_batch_idempotency_key(Some("ldc_0123456789abcdef0123456789ab"), 0).unwrap();
        let k1 = derive_batch_idempotency_key(Some("ldc_0123456789abcdef0123456789ab"), 1).unwrap();
        assert_ne!(k0, k1);
        assert_eq!(k0, "ldc_0123456789abcdef0123456789ab_0");
        assert_eq!(k1, "ldc_0123456789abcdef0123456789ab_1");
        assert!(k0.len() <= 50);

        let long_base = "x".repeat(80);
        let k9 = derive_batch_idempotency_key(Some(&long_base), 9).unwrap();
        assert!(k9.len() <= 50);
        assert!(k9.ends_with("_9"));
    }

    #[test]
    fn test_validate_manual_event_timed_and_all_day() {
        let timed = ManualCreateEventRequest {
            calendar_id: Some("primary".to_string()),
            summary: "产品同步".to_string(),
            description: "讨论 v1.1".to_string(),
            is_all_day: false,
            start_iso: Some("2026-12-15T16:00:00+08:00".to_string()),
            end_iso: Some("2026-12-15T16:30:00+08:00".to_string()),
            start_date: None,
            end_date: None,
            timezone: "Asia/Shanghai".to_string(),
            need_video_meeting: true,
            idempotency_key: Some("ldc_manual_1".to_string()),
        };
        let v = validate_manual_event(&timed).unwrap();
        assert_eq!(v.display_time, "12月15日 (周二) 16:00 - 16:30");
        assert!(v.need_video_meeting);

        let all_day = ManualCreateEventRequest {
            calendar_id: None,
            summary: "外出调研".to_string(),
            description: String::new(),
            is_all_day: true,
            start_iso: None,
            end_iso: None,
            start_date: Some("2026-12-16".to_string()),
            end_date: Some("2026-12-17".to_string()),
            timezone: "Asia/Shanghai".to_string(),
            need_video_meeting: false,
            idempotency_key: None,
        };
        let v2 = validate_manual_event(&all_day).unwrap();
        assert_eq!(v2.display_time, "12月16日 (周三) 全天");
        assert!(v2.is_all_day);

        let empty_title = ManualCreateEventRequest {
            summary: "   ".to_string(),
            ..timed
        };
        assert!(validate_manual_event(&empty_title).is_err());
    }

    #[test]
    fn test_validate_update_event_time() {
        let ok_req = UpdateEventTimeRequest {
            calendar_id: "cal_1".to_string(),
            event_id: "evt_1".to_string(),
            start_iso: "2026-12-16T14:15:00+08:00".to_string(),
            end_iso: "2026-12-16T15:30:00+08:00".to_string(),
            timezone: "Asia/Shanghai".to_string(),
        };
        let (s, e, disp) = validate_update_event_time(&ok_req).unwrap();
        assert!(e > s);
        assert_eq!(disp, "12月16日 (周三) 14:15 - 15:30");

        let bad_order = UpdateEventTimeRequest {
            end_iso: "2026-12-16T14:00:00+08:00".to_string(),
            ..ok_req.clone()
        };
        assert!(validate_update_event_time(&bad_order).is_err());

        let missing_id = UpdateEventTimeRequest {
            event_id: " ".to_string(),
            ..ok_req
        };
        assert!(validate_update_event_time(&missing_id).is_err());
    }
}
