use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::Mutex;
use tauri::WebviewWindow;

pub const MIN_ZOOM: f64 = 0.60;
pub const MAX_ZOOM: f64 = 1.15;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WindowLayerMode {
    Desktop,
    Normal,
    Topmost,
}

impl WindowLayerMode {
    pub fn as_str(&self) -> &'static str {
        match self {
            WindowLayerMode::Desktop => "desktop",
            WindowLayerMode::Normal => "normal",
            WindowLayerMode::Topmost => "topmost",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "desktop" => Some(WindowLayerMode::Desktop),
            "normal" => Some(WindowLayerMode::Normal),
            "topmost" => Some(WindowLayerMode::Topmost),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SurfaceMaterial {
    Acrylic,
    WallpaperBlend,
    FeishuSolid,
}

impl SurfaceMaterial {
    pub fn as_str(&self) -> &'static str {
        match self {
            SurfaceMaterial::Acrylic => "acrylic",
            SurfaceMaterial::WallpaperBlend => "wallpaper_blend",
            SurfaceMaterial::FeishuSolid => "feishu_solid",
        }
    }

    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "acrylic" => Some(SurfaceMaterial::Acrylic),
            "wallpaper_blend" => Some(SurfaceMaterial::WallpaperBlend),
            "feishu_solid" => Some(SurfaceMaterial::FeishuSolid),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct WindowBounds {
    pub x: i32,
    pub y: i32,
    pub width: i32,
    pub height: i32,
}

#[derive(Debug, Clone, Copy)]
pub struct PropDragSession {
    pub corner: PropCorner,
    pub anchor_x: f64,
    pub anchor_y: f64,
    pub start_w: f64,
    pub start_h: f64,
    pub start_zoom: f64,
    pub cursor_offset_x: f64,
    pub cursor_offset_y: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PropCorner {
    Nw,
    Ne,
    Sw,
    Se,
}

impl PropCorner {
    pub fn from_str(s: &str) -> Option<Self> {
        match s {
            "nw" => Some(PropCorner::Nw),
            "ne" => Some(PropCorner::Ne),
            "sw" => Some(PropCorner::Sw),
            "se" => Some(PropCorner::Se),
            _ => None,
        }
    }
}

pub struct PropDragState(pub Mutex<Option<PropDragSession>>);

static IS_DESKTOP_PINNED: AtomicBool = AtomicBool::new(false);
static PEEKING_ACTIVE: AtomicBool = AtomicBool::new(false);
static ORIGINAL_WNDPROC: AtomicIsize = AtomicIsize::new(0);
static SUBCLASSED_HWND: AtomicIsize = AtomicIsize::new(0);

#[cfg(windows)]
mod win_impl {
    use super::*;
    use std::ffi::c_void;
    use std::path::Path;
    use windows_sys::Win32::Foundation::{
        GetLastError, BOOL, ERROR_ALREADY_EXISTS, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM,
    };
    use windows_sys::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_USE_IMMERSIVE_DARK_MODE, DWMWA_WINDOW_CORNER_PREFERENCE,
        DWMWCP_ROUND,
    };
    use windows_sys::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromPoint, MonitorFromRect, MONITORINFO, MONITOR_DEFAULTTONULL,
        MONITOR_DEFAULTTOPRIMARY,
    };
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_CLASSES_ROOT, KEY_READ, REG_SZ,
    };
    use windows_sys::Win32::System::Threading::CreateMutexW;
    use windows_sys::Win32::UI::Shell::ShellExecuteW;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallWindowProcW, EnumWindows, FindWindowExW, FindWindowW, GetCursorPos, GetWindowLongPtrW,
        GetWindowRect, PostMessageW, SetForegroundWindow, SetWindowLongPtrW, SetWindowPos,
        ShowWindow, GWL_EXSTYLE, GWLP_HWNDPARENT, GWLP_WNDPROC, HWND_BOTTOM, HWND_NOTOPMOST,
        HWND_TOP, HWND_TOPMOST, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE,
        SWP_NOZORDER, SW_HIDE, SW_SHOW, SW_SHOWNOACTIVATE, SW_SHOWNORMAL, WA_INACTIVE,
        WINDOWPOS, WM_ACTIVATE, WM_APP, WM_WINDOWPOSCHANGING, WNDPROC, WS_EX_APPWINDOW,
        WS_EX_TOOLWINDOW,
    };

    const WM_APP_PEEK: u32 = WM_APP + 42;
    const SINGLE_INSTANCE_MUTEX: &str = "Local\\LarkDeskCalendar_SingleInstance_v1";

    fn to_wide_null(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// Prevent launching duplicate background copies when the user double-clicks the exe again.
    /// If an instance is already running, surface it for peek and return false so caller exits.
    pub fn acquire_single_instance_or_activate() -> bool {
        unsafe {
            let name = to_wide_null(SINGLE_INSTANCE_MUTEX);
            let handle = CreateMutexW(std::ptr::null(), 0, name.as_ptr());
            if handle.is_null() {
                return true;
            }
            if GetLastError() == ERROR_ALREADY_EXISTS {
                let cls = to_wide_null("Tauri Window");
                let title = to_wide_null("飞书日历");
                let existing = FindWindowW(cls.as_ptr(), title.as_ptr());
                if !existing.is_null() {
                    PostMessageW(existing, WM_APP_PEEK, 0, 0);
                }
                return false;
            }
            // Keep mutex handle alive for process lifetime
            true
        }
    }

    unsafe fn find_desktop_shell_owner() -> HWND {
        let progman_cls = to_wide_null("Progman");
        let defview_cls = to_wide_null("SHELLDLL_DefView");

        let progman = FindWindowW(progman_cls.as_ptr(), std::ptr::null());
        if !progman.is_null() {
            let defview = FindWindowExW(
                progman,
                std::ptr::null_mut(),
                defview_cls.as_ptr(),
                std::ptr::null(),
            );
            if !defview.is_null() {
                return progman;
            }
        }

        let mut found: HWND = std::ptr::null_mut();

        unsafe extern "system" fn enum_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let defview_cls: [u16; 17] = [
                b'S' as u16,
                b'H' as u16,
                b'E' as u16,
                b'L' as u16,
                b'L' as u16,
                b'D' as u16,
                b'L' as u16,
                b'L' as u16,
                b'_' as u16,
                b'D' as u16,
                b'e' as u16,
                b'f' as u16,
                b'V' as u16,
                b'i' as u16,
                b'e' as u16,
                b'w' as u16,
                0,
            ];
            let defview = FindWindowExW(
                hwnd,
                std::ptr::null_mut(),
                defview_cls.as_ptr(),
                std::ptr::null(),
            );
            if !defview.is_null() {
                *(lparam as *mut HWND) = hwnd;
                return 0;
            }
            1
        }

        EnumWindows(Some(enum_proc), &mut found as *mut HWND as LPARAM);
        if !found.is_null() {
            found
        } else {
            progman
        }
    }

    unsafe extern "system" fn desktop_pin_wndproc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_APP_PEEK {
            if IS_DESKTOP_PINNED.load(Ordering::Acquire) {
                PEEKING_ACTIVE.store(true, Ordering::Release);
            }
            ShowWindow(hwnd, SW_SHOW);
            SetWindowPos(hwnd, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE);
            SetForegroundWindow(hwnd);
            return 0;
        }

        if msg == WM_ACTIVATE {
            let active_state = (wparam & 0xFFFF) as u32;
            if active_state == WA_INACTIVE && IS_DESKTOP_PINNED.load(Ordering::Relaxed) {
                if PEEKING_ACTIVE.swap(false, Ordering::AcqRel) {
                    SetWindowPos(
                        hwnd,
                        HWND_BOTTOM,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                }
            }
        } else if msg == WM_WINDOWPOSCHANGING
            && IS_DESKTOP_PINNED.load(Ordering::Relaxed)
            && !PEEKING_ACTIVE.load(Ordering::Relaxed)
        {
            let wp = lparam as *mut WINDOWPOS;
            if !wp.is_null() {
                (*wp).hwndInsertAfter = HWND_BOTTOM;
            }
        }

        let orig = ORIGINAL_WNDPROC.load(Ordering::Relaxed);
        if orig != 0 {
            let proc_fn: WNDPROC = Some(std::mem::transmute(orig));
            CallWindowProcW(proc_fn, hwnd, msg, wparam, lparam)
        } else {
            0
        }
    }

    unsafe fn ensure_subclassed(hwnd: HWND) {
        let hwnd_val = hwnd as isize;
        if SUBCLASSED_HWND.load(Ordering::Acquire) == hwnd_val {
            return;
        }
        let prev = SetWindowLongPtrW(
            hwnd,
            GWLP_WNDPROC,
            desktop_pin_wndproc as *const () as isize,
        );
        if prev != 0 {
            ORIGINAL_WNDPROC.store(prev, Ordering::Release);
            SUBCLASSED_HWND.store(hwnd_val, Ordering::Release);
        }
    }

    pub fn apply_rounded_corners(window: &WebviewWindow) {
        if let Ok(raw) = window.hwnd() {
            let hwnd: HWND = raw.0 as *mut c_void;
            unsafe {
                let pref = DWMWCP_ROUND as u32;
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_WINDOW_CORNER_PREFERENCE as u32,
                    &pref as *const u32 as *const c_void,
                    std::mem::size_of::<u32>() as u32,
                );
                let dark: u32 = 0;
                let _ = DwmSetWindowAttribute(
                    hwnd,
                    DWMWA_USE_IMMERSIVE_DARK_MODE as u32,
                    &dark as *const u32 as *const c_void,
                    std::mem::size_of::<u32>() as u32,
                );
            }
        }
    }

    pub fn apply_surface(window: &WebviewWindow, material: SurfaceMaterial) {
        apply_rounded_corners(window);
        match material {
            SurfaceMaterial::Acrylic => {
                let _ = window_vibrancy::apply_acrylic(window, Some((255, 255, 255, 170)));
            }
            SurfaceMaterial::WallpaperBlend | SurfaceMaterial::FeishuSolid => {
                let _ = window_vibrancy::clear_acrylic(window);
            }
        }
    }

    pub fn apply_mode(
        window: &WebviewWindow,
        mode: WindowLayerMode,
        reveal_for_peek: bool,
    ) -> Result<(), String> {
        let raw = window
            .hwnd()
            .map_err(|e| format!("获取窗口句柄失败：{}", e))?;
        let hwnd: HWND = raw.0 as *mut c_void;

        unsafe {
            ensure_subclassed(hwnd);

            let was_visible = window.is_visible().unwrap_or(false);
            let mut ex_style = GetWindowLongPtrW(hwnd, GWL_EXSTYLE);

            match mode {
                WindowLayerMode::Desktop => {
                    IS_DESKTOP_PINNED.store(true, Ordering::Release);
                    PEEKING_ACTIVE.store(reveal_for_peek, Ordering::Release);

                    if was_visible {
                        ShowWindow(hwnd, SW_HIDE);
                    }

                    ex_style |= WS_EX_TOOLWINDOW as isize;
                    ex_style &= !(WS_EX_APPWINDOW as isize);
                    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style);

                    let owner = find_desktop_shell_owner();
                    if !owner.is_null() {
                        SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, owner as isize);
                    }

                    if reveal_for_peek {
                        ShowWindow(hwnd, SW_SHOW);
                        SetWindowPos(
                            hwnd,
                            HWND_TOP,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED,
                        );
                        SetForegroundWindow(hwnd);
                    } else {
                        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                        SetWindowPos(
                            hwnd,
                            HWND_BOTTOM,
                            0,
                            0,
                            0,
                            0,
                            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                        );
                    }
                }
                WindowLayerMode::Normal => {
                    IS_DESKTOP_PINNED.store(false, Ordering::Release);
                    PEEKING_ACTIVE.store(false, Ordering::Release);

                    if was_visible {
                        ShowWindow(hwnd, SW_HIDE);
                    }

                    SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0);
                    ex_style &= !(WS_EX_TOOLWINDOW as isize);
                    ex_style |= WS_EX_APPWINDOW as isize;
                    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style);

                    ShowWindow(hwnd, SW_SHOW);
                    SetWindowPos(
                        hwnd,
                        HWND_NOTOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED,
                    );
                    SetForegroundWindow(hwnd);
                }
                WindowLayerMode::Topmost => {
                    IS_DESKTOP_PINNED.store(false, Ordering::Release);
                    PEEKING_ACTIVE.store(false, Ordering::Release);

                    if was_visible {
                        ShowWindow(hwnd, SW_HIDE);
                    }

                    SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0);
                    ex_style |= WS_EX_TOOLWINDOW as isize;
                    ex_style &= !(WS_EX_APPWINDOW as isize);
                    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex_style);

                    ShowWindow(hwnd, SW_SHOW);
                    SetWindowPos(
                        hwnd,
                        HWND_TOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED,
                    );
                    SetForegroundWindow(hwnd);
                }
            }
        }

        Ok(())
    }

    pub fn bring_for_peek(window: &WebviewWindow) {
        if let Ok(raw) = window.hwnd() {
            let hwnd: HWND = raw.0 as *mut c_void;
            unsafe {
                if IS_DESKTOP_PINNED.load(Ordering::Acquire) {
                    PEEKING_ACTIVE.store(true, Ordering::Release);
                }
                ShowWindow(hwnd, SW_SHOW);
                SetWindowPos(hwnd, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE);
                SetForegroundWindow(hwnd);
            }
        }
    }

    pub fn get_bounds(window: &WebviewWindow) -> Result<WindowBounds, String> {
        let raw = window.hwnd().map_err(|e| e.to_string())?;
        let hwnd: HWND = raw.0 as *mut c_void;
        let mut rect = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        unsafe {
            if GetWindowRect(hwnd, &mut rect) == 0 {
                return Err("获取窗口位置失败".to_string());
            }
        }
        Ok(WindowBounds {
            x: rect.left,
            y: rect.top,
            width: rect.right - rect.left,
            height: rect.bottom - rect.top,
        })
    }

    /// Restore saved physical window bounds ONLY if at least 120×80 px of the window lies inside
    /// an active monitor's work area. Prevents off-screen or sliver-only windows after unplugging displays.
    pub fn restore_bounds_safely(window: &WebviewWindow, bounds: WindowBounds) -> Result<bool, String> {
        if bounds.width < 240 || bounds.height < 150 || bounds.width > 4000 || bounds.height > 2600 {
            return Ok(false);
        }
        let rect = RECT {
            left: bounds.x,
            top: bounds.y,
            right: bounds.x + bounds.width,
            bottom: bounds.y + bounds.height,
        };
        let raw = window.hwnd().map_err(|e| e.to_string())?;
        let hwnd: HWND = raw.0 as *mut c_void;
        unsafe {
            let monitor = MonitorFromRect(&rect, MONITOR_DEFAULTTONULL);
            if monitor.is_null() {
                return Ok(false);
            }
            let mut mi = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                rcMonitor: RECT { left: 0, top: 0, right: 0, bottom: 0 },
                rcWork: RECT { left: 0, top: 0, right: 0, bottom: 0 },
                dwFlags: 0,
            };
            if GetMonitorInfoW(monitor, &mut mi) == 0 {
                return Ok(false);
            }
            let inter_w = rect.right.min(mi.rcWork.right) - rect.left.max(mi.rcWork.left);
            let inter_h = rect.bottom.min(mi.rcWork.bottom) - rect.top.max(mi.rcWork.top);
            if inter_w < 120 || inter_h < 80 {
                return Ok(false);
            }
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                bounds.x,
                bounds.y,
                bounds.width,
                bounds.height,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
        Ok(true)
    }

    pub fn reset_to_primary_center(window: &WebviewWindow) -> Result<(), String> {
        let raw = window.hwnd().map_err(|e| e.to_string())?;
        let hwnd: HWND = raw.0 as *mut c_void;
        unsafe {
            let monitor = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
            if monitor.is_null() {
                return Err("无法定位主显示器".to_string());
            }
            let mut mi = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                rcMonitor: RECT { left: 0, top: 0, right: 0, bottom: 0 },
                rcWork: RECT { left: 0, top: 0, right: 0, bottom: 0 },
                dwFlags: 0,
            };
            if GetMonitorInfoW(monitor, &mut mi) == 0 {
                return Err("获取主显示器工作区失败".to_string());
            }
            let mut cur = RECT { left: 0, top: 0, right: 0, bottom: 0 };
            let (cur_w, cur_h) = if GetWindowRect(hwnd, &mut cur) != 0 {
                ((cur.right - cur.left).max(260), (cur.bottom - cur.top).max(160))
            } else {
                (840, 540)
            };
            let work_w = (mi.rcWork.right - mi.rcWork.left).max(320);
            let work_h = (mi.rcWork.bottom - mi.rcWork.top).max(240);
            let final_w = cur_w.min(work_w - 40);
            let final_h = cur_h.min(work_h - 40);
            let x = mi.rcWork.left + (work_w - final_w) / 2;
            let y = mi.rcWork.top + (work_h - final_h) / 2;

            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                x,
                y,
                final_w,
                final_h,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
            bring_for_peek(window);
        }
        Ok(())
    }

    pub fn begin_prop_drag(
        window: &WebviewWindow,
        corner: PropCorner,
        current_zoom: f64,
    ) -> Result<PropDragSession, String> {
        let raw = window.hwnd().map_err(|e| e.to_string())?;
        let hwnd: HWND = raw.0 as *mut c_void;

        let mut rect = RECT {
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
        };
        let mut cursor = POINT { x: 0, y: 0 };

        unsafe {
            if GetWindowRect(hwnd, &mut rect) == 0 {
                return Err("获取窗口坐标失败".to_string());
            }
            if GetCursorPos(&mut cursor) == 0 {
                return Err("获取鼠标坐标失败".to_string());
            }
        }

        let start_w = ((rect.right - rect.left).max(120)) as f64;
        let start_h = ((rect.bottom - rect.top).max(120)) as f64;
        let safe_zoom = current_zoom.clamp(MIN_ZOOM, MAX_ZOOM);

        let (anchor_x, anchor_y, dragged_x, dragged_y) = match corner {
            PropCorner::Nw => (
                rect.right as f64,
                rect.bottom as f64,
                rect.left as f64,
                rect.top as f64,
            ),
            PropCorner::Ne => (
                rect.left as f64,
                rect.bottom as f64,
                rect.right as f64,
                rect.top as f64,
            ),
            PropCorner::Sw => (
                rect.right as f64,
                rect.top as f64,
                rect.left as f64,
                rect.bottom as f64,
            ),
            PropCorner::Se => (
                rect.left as f64,
                rect.top as f64,
                rect.right as f64,
                rect.bottom as f64,
            ),
        };

        Ok(PropDragSession {
            corner,
            anchor_x,
            anchor_y,
            start_w,
            start_h,
            start_zoom: safe_zoom,
            cursor_offset_x: cursor.x as f64 - dragged_x,
            cursor_offset_y: cursor.y as f64 - dragged_y,
        })
    }

    pub fn step_prop_drag(
        window: &WebviewWindow,
        session: PropDragSession,
    ) -> Result<f64, String> {
        let raw = window.hwnd().map_err(|e| e.to_string())?;
        let hwnd: HWND = raw.0 as *mut c_void;

        let mut cursor = POINT { x: 0, y: 0 };
        unsafe {
            if GetCursorPos(&mut cursor) == 0 {
                return Ok(session.start_zoom);
            }
        }

        let corner_x = cursor.x as f64 - session.cursor_offset_x;
        let corner_y = cursor.y as f64 - session.cursor_offset_y;

        let (raw_w, raw_h) = match session.corner {
            PropCorner::Nw => (session.anchor_x - corner_x, session.anchor_y - corner_y),
            PropCorner::Ne => (corner_x - session.anchor_x, session.anchor_y - corner_y),
            PropCorner::Sw => (session.anchor_x - corner_x, corner_y - session.anchor_y),
            PropCorner::Se => (corner_x - session.anchor_x, corner_y - session.anchor_y),
        };

        let ratio_w = raw_w / session.start_w;
        let ratio_h = raw_h / session.start_h;
        let avg_ratio = (ratio_w + ratio_h) * 0.5;

        let next_zoom = (session.start_zoom * avg_ratio).clamp(MIN_ZOOM, MAX_ZOOM);
        let clamped_ratio = next_zoom / session.start_zoom;

        let new_w = (session.start_w * clamped_ratio).round().max(260.0) as i32;
        let new_h = (session.start_h * clamped_ratio).round().max(160.0) as i32;

        let (new_x, new_y) = match session.corner {
            PropCorner::Nw => (
                (session.anchor_x - new_w as f64).round() as i32,
                (session.anchor_y - new_h as f64).round() as i32,
            ),
            PropCorner::Ne => (
                session.anchor_x.round() as i32,
                (session.anchor_y - new_h as f64).round() as i32,
            ),
            PropCorner::Sw => (
                (session.anchor_x - new_w as f64).round() as i32,
                session.anchor_y.round() as i32,
            ),
            PropCorner::Se => (
                session.anchor_x.round() as i32,
                session.anchor_y.round() as i32,
            ),
        };

        unsafe {
            SetWindowPos(
                hwnd,
                std::ptr::null_mut(),
                new_x,
                new_y,
                new_w,
                new_h,
                SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }

        let rounded_zoom = (next_zoom * 100.0).round() / 100.0;
        let _ = window.set_zoom(rounded_zoom);
        Ok(rounded_zoom)
    }

    /// Check if a custom URL protocol (`feishu` or `lark`) is registered in Windows Registry
    /// AND its target executable actually exists on disk.
    fn is_protocol_client_installed(scheme: &str) -> bool {
        let subkey = to_wide_null(&format!("{}\\shell\\open\\command", scheme));
        let mut hkey: HKEY = std::ptr::null_mut();
        unsafe {
            if RegOpenKeyExW(HKEY_CLASSES_ROOT, subkey.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
                return false;
            }
            let mut reg_type: u32 = 0;
            let mut buf = [0u16; 520];
            let mut buf_bytes: u32 = (buf.len() * 2) as u32;
            let status = RegQueryValueExW(
                hkey,
                std::ptr::null(),
                std::ptr::null_mut(),
                &mut reg_type,
                buf.as_mut_ptr() as *mut u8,
                &mut buf_bytes,
            );
            RegCloseKey(hkey);
            if status != 0 || reg_type != REG_SZ || buf_bytes < 4 {
                return false;
            }
            let len = (buf_bytes as usize / 2).min(buf.len());
            let cmd = String::from_utf16_lossy(&buf[..len])
                .trim_end_matches('\0')
                .trim()
                .to_string();

            // Extract executable path from `"C:\...\Feishu.exe" -- --open-url="%1"`
            let exe_path = if let Some(rest) = cmd.strip_prefix('"') {
                rest.split('"').next().unwrap_or("")
            } else {
                cmd.split_whitespace().next().unwrap_or("")
            };

            !exe_path.is_empty() && Path::new(exe_path).is_file()
        }
    }

    /// Convert Feishu/Lark HTTPS AppLink into direct desktop protocol URL when client is installed,
    /// bypassing the browser login page completely; falls back to HTTPS web URL if client is absent.
    pub fn resolve_preferred_url(url: &str) -> String {
        if let Some(rest) = url.strip_prefix("https://applink.feishu.cn/") {
            if is_protocol_client_installed("feishu") {
                return format!("feishu://applink.feishu.cn/{}", rest);
            }
        } else if let Some(rest) = url.strip_prefix("https://applink.larksuite.com/") {
            if is_protocol_client_installed("lark") {
                return format!("lark://applink.larksuite.com/{}", rest);
            }
        }
        url.to_string()
    }

    pub fn open_url(url: &str) -> Result<(), String> {
        let resolved = resolve_preferred_url(url);
        let operation = to_wide_null("open");
        let target = to_wide_null(&resolved);
        let code = unsafe {
            ShellExecuteW(
                std::ptr::null_mut(),
                operation.as_ptr(),
                target.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                SW_SHOWNORMAL,
            ) as isize
        };
        if code <= 32 {
            // If native protocol unexpectedly failed, fall back once to original https URL
            if resolved != url {
                let fallback = to_wide_null(url);
                let fb_code = unsafe {
                    ShellExecuteW(
                        std::ptr::null_mut(),
                        operation.as_ptr(),
                        fallback.as_ptr(),
                        std::ptr::null(),
                        std::ptr::null(),
                        SW_SHOWNORMAL,
                    ) as isize
                };
                if fb_code > 32 {
                    return Ok(());
                }
            }
            Err(format!("打开链接失败（系统错误码 {}）", code))
        } else {
            Ok(())
        }
    }
}

pub fn acquire_single_instance_or_activate() -> bool {
    #[cfg(windows)]
    {
        win_impl::acquire_single_instance_or_activate()
    }
    #[cfg(not(windows))]
    {
        true
    }
}

pub fn apply_window_mode(
    window: &WebviewWindow,
    mode: WindowLayerMode,
    reveal_for_peek: bool,
) -> Result<(), String> {
    #[cfg(windows)]
    {
        win_impl::apply_mode(window, mode, reveal_for_peek)
    }
    #[cfg(not(windows))]
    {
        let _ = reveal_for_peek;
        match mode {
            WindowLayerMode::Topmost => {
                let _ = window.set_always_on_top(true);
            }
            WindowLayerMode::Normal | WindowLayerMode::Desktop => {
                let _ = window.set_always_on_top(false);
            }
        }
        let _ = window.show();
        Ok(())
    }
}

pub fn apply_surface_material(window: &WebviewWindow, material: SurfaceMaterial) {
    #[cfg(windows)]
    {
        win_impl::apply_surface(window, material);
    }
    #[cfg(not(windows))]
    {
        let _ = (window, material);
    }
}

pub fn bring_window_for_peek(window: &WebviewWindow) {
    #[cfg(windows)]
    {
        win_impl::bring_for_peek(window);
    }
    #[cfg(not(windows))]
    {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn get_window_bounds(window: &WebviewWindow) -> Result<WindowBounds, String> {
    #[cfg(windows)]
    {
        win_impl::get_bounds(window)
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        Err("当前平台暂不支持窗口位置保存".to_string())
    }
}

pub fn restore_window_bounds_safely(
    window: &WebviewWindow,
    bounds: WindowBounds,
) -> Result<bool, String> {
    #[cfg(windows)]
    {
        win_impl::restore_bounds_safely(window, bounds)
    }
    #[cfg(not(windows))]
    {
        let _ = (window, bounds);
        Ok(false)
    }
}

pub fn reset_window_to_primary_center(window: &WebviewWindow) -> Result<(), String> {
    #[cfg(windows)]
    {
        win_impl::reset_to_primary_center(window)
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        Ok(())
    }
}

pub fn begin_prop_drag(
    window: &WebviewWindow,
    corner: PropCorner,
    current_zoom: f64,
) -> Result<PropDragSession, String> {
    #[cfg(windows)]
    {
        win_impl::begin_prop_drag(window, corner, current_zoom)
    }
    #[cfg(not(windows))]
    {
        let _ = (window, corner, current_zoom);
        Err("当前平台暂不支持原生等比拖拽".to_string())
    }
}

pub fn step_prop_drag(window: &WebviewWindow, session: PropDragSession) -> Result<f64, String> {
    #[cfg(windows)]
    {
        win_impl::step_prop_drag(window, session)
    }
    #[cfg(not(windows))]
    {
        let _ = (window, session);
        Ok(1.0)
    }
}

pub fn open_external_url_validated(url: &str) -> Result<(), String> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("无效的链接地址".to_string());
    }
    let allowed = trimmed.starts_with("https://")
        || trimmed.starts_with("http://")
        || trimmed.starts_with("feishu://")
        || trimmed.starts_with("lark://");
    if !allowed {
        return Err("仅允许打开 http/https/feishu/lark 协议链接".to_string());
    }

    #[cfg(windows)]
    {
        win_impl::open_url(trimmed)
    }
    #[cfg(not(windows))]
    {
        let _ = trimmed;
        Err("当前平台暂未实现外部链接打开".to_string())
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::win_impl::resolve_preferred_url;

    #[test]
    fn test_feishu_applink_resolves_to_local_protocol_when_installed() {
        let web = "https://applink.feishu.cn/client/calendar/event/detail?calendarId=123&key=abc";
        let resolved = resolve_preferred_url(web);
        println!("Resolved AppLink => {}", resolved);
        assert!(
            resolved.starts_with("feishu://applink.feishu.cn/") || resolved == web,
            "Unexpected resolved url: {}",
            resolved
        );
    }

    #[test]
    fn test_feishu_create_event_applink_preserves_time_params() {
        let web = "https://applink.feishu.cn/client/calendar/event/create?startTime=1797318000&endTime=1797321600";
        let resolved = resolve_preferred_url(web);
        assert!(
            resolved.ends_with("/client/calendar/event/create?startTime=1797318000&endTime=1797321600"),
            "Query parameters were altered: {}",
            resolved
        );
        assert!(
            resolved.starts_with("feishu://applink.feishu.cn/") || resolved == web,
            "Unexpected scheme: {}",
            resolved
        );
    }
}
