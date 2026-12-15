mod lark_cli;
mod quick_add;
mod tray;
mod win_desktop;

use crate::lark_cli::{check_lark_cli, delete_primary_event, fetch_calendar_events, list_calendars};
use crate::quick_add::{
    create_manual_event, delete_ai_api_key, load_ai_api_key, quick_add_event_with_llm,
    save_ai_api_key, test_llm_connection, update_event_time,
};
use crate::tray::{setup_tray, TrayControls};
use crate::win_desktop::{
    acquire_single_instance_or_activate, apply_surface_material, apply_window_mode,
    begin_prop_drag, get_window_bounds, open_external_url_validated,
    reset_window_to_primary_center, restore_window_bounds_safely, step_prop_drag, PropCorner,
    PropDragState, SurfaceMaterial, WindowBounds, WindowLayerMode, MAX_ZOOM, MIN_ZOOM,
};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

#[tauri::command]
fn set_window_mode(
    app: AppHandle,
    controls: State<'_, TrayControls<tauri::Wry>>,
    mode: String,
    reveal_for_peek: Option<bool>,
) -> Result<String, String> {
    let parsed =
        WindowLayerMode::from_str(&mode).ok_or_else(|| format!("不支持的窗口模式：{}", mode))?;

    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "找不到主窗口".to_string())?;

    apply_window_mode(&win, parsed, reveal_for_peek.unwrap_or(false))?;
    controls.sync_mode(parsed);
    Ok(parsed.as_str().to_string())
}

#[tauri::command]
fn set_surface_material(
    app: AppHandle,
    controls: State<'_, TrayControls<tauri::Wry>>,
    material: String,
) -> Result<String, String> {
    let parsed = SurfaceMaterial::from_str(&material)
        .ok_or_else(|| format!("不支持的外观材质：{}", material))?;
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "找不到主窗口".to_string())?;
    apply_surface_material(&win, parsed);
    controls.sync_surface(parsed);
    Ok(parsed.as_str().to_string())
}

#[tauri::command]
fn set_webview_zoom(
    app: AppHandle,
    controls: State<'_, TrayControls<tauri::Wry>>,
    zoom: f64,
) -> Result<f64, String> {
    let clamped = zoom.clamp(MIN_ZOOM, MAX_ZOOM);
    let rounded = (clamped * 100.0).round() / 100.0;
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "找不到主窗口".to_string())?;
    win.set_zoom(rounded).map_err(|e| e.to_string())?;
    controls.sync_zoom((rounded * 100.0).round() as u8);
    Ok(rounded)
}

#[tauri::command]
fn begin_proportional_resize(
    app: AppHandle,
    drag_state: State<'_, PropDragState>,
    corner: String,
    current_zoom: f64,
) -> Result<(), String> {
    let parsed_corner =
        PropCorner::from_str(&corner).ok_or_else(|| format!("无效的角标方向：{}", corner))?;
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "找不到主窗口".to_string())?;
    let session = begin_prop_drag(&win, parsed_corner, current_zoom)?;
    if let Ok(mut guard) = drag_state.0.lock() {
        *guard = Some(session);
    }
    Ok(())
}

#[tauri::command]
fn step_proportional_resize(
    app: AppHandle,
    drag_state: State<'_, PropDragState>,
    controls: State<'_, TrayControls<tauri::Wry>>,
) -> Result<f64, String> {
    let session_opt = drag_state.0.lock().ok().and_then(|g| *g);
    let Some(session) = session_opt else {
        return Ok(1.0);
    };
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "找不到主窗口".to_string())?;
    let zoom = step_prop_drag(&win, session)?;
    controls.sync_zoom((zoom * 100.0).round() as u8);
    Ok(zoom)
}

#[tauri::command]
fn end_proportional_resize(drag_state: State<'_, PropDragState>) {
    if let Ok(mut guard) = drag_state.0.lock() {
        *guard = None;
    }
}

#[tauri::command]
fn get_saved_window_bounds(app: AppHandle) -> Result<WindowBounds, String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "找不到主窗口".to_string())?;
    get_window_bounds(&win)
}

#[tauri::command]
fn restore_saved_window_bounds(app: AppHandle, bounds: WindowBounds) -> Result<bool, String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "找不到主窗口".to_string())?;
    restore_window_bounds_safely(&win, bounds)
}

#[tauri::command]
fn reset_window_position(app: AppHandle) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "找不到主窗口".to_string())?;
    reset_window_to_primary_center(&win)
}

#[tauri::command]
fn sync_tray_opacity(controls: State<'_, TrayControls<tauri::Wry>>, opacity_pct: u8) {
    controls.sync_opacity(opacity_pct);
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    open_external_url_validated(&url)
}

#[tauri::command]
fn hide_to_tray(app: AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        win.hide().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if !acquire_single_instance_or_activate() {
        return;
    }

    tauri::Builder::default()
        .manage(PropDragState(Mutex::new(None)))
        .setup(|app| {
            setup_tray(app)?;
            if let Some(win) = app.get_webview_window("main") {
                let _ = apply_window_mode(&win, WindowLayerMode::Desktop, true);
                apply_surface_material(&win, SurfaceMaterial::Acrylic);
                let _ = win.set_zoom(0.80);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            check_lark_cli,
            list_calendars,
            fetch_calendar_events,
            delete_primary_event,
            save_ai_api_key,
            load_ai_api_key,
            delete_ai_api_key,
            test_llm_connection,
            quick_add_event_with_llm,
            create_manual_event,
            update_event_time,
            set_window_mode,
            set_surface_material,
            set_webview_zoom,
            begin_proportional_resize,
            step_proportional_resize,
            end_proportional_resize,
            get_saved_window_bounds,
            restore_saved_window_bounds,
            reset_window_position,
            sync_tray_opacity,
            open_external_url,
            hide_to_tray,
            quit_app,
        ])
        .run(tauri::generate_context!())
        .expect("error while running lark-desk-calendar");
}
