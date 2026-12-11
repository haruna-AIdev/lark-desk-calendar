use crate::win_desktop::{
    apply_surface_material, apply_window_mode, bring_window_for_peek,
    reset_window_to_primary_center, SurfaceMaterial, WindowLayerMode,
};
use std::sync::Mutex;
use tauri::menu::{CheckMenuItem, CheckMenuItemBuilder, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, Emitter, Manager, Runtime};

pub struct TrayControls<R: Runtime> {
    pub mode_desktop: CheckMenuItem<R>,
    pub mode_normal: CheckMenuItem<R>,
    pub mode_topmost: CheckMenuItem<R>,
    pub surface_acrylic: CheckMenuItem<R>,
    pub surface_blend: CheckMenuItem<R>,
    pub surface_solid: CheckMenuItem<R>,
    pub zoom_items: Vec<(u8, CheckMenuItem<R>)>,
    pub opacity_items: Vec<(u8, CheckMenuItem<R>)>,
    pub current_mode: Mutex<WindowLayerMode>,
}

impl<R: Runtime> TrayControls<R> {
    pub fn sync_mode(&self, mode: WindowLayerMode) {
        if let Ok(mut guard) = self.current_mode.lock() {
            *guard = mode;
        }
        let _ = self.mode_desktop.set_checked(mode == WindowLayerMode::Desktop);
        let _ = self.mode_normal.set_checked(mode == WindowLayerMode::Normal);
        let _ = self.mode_topmost.set_checked(mode == WindowLayerMode::Topmost);
    }

    pub fn sync_surface(&self, surface: SurfaceMaterial) {
        let _ = self.surface_acrylic.set_checked(surface == SurfaceMaterial::Acrylic);
        let _ = self.surface_blend.set_checked(surface == SurfaceMaterial::WallpaperBlend);
        let _ = self.surface_solid.set_checked(surface == SurfaceMaterial::FeishuSolid);
    }

    pub fn sync_zoom(&self, pct: u8) {
        for (value, item) in &self.zoom_items {
            let _ = item.set_checked(*value == pct);
        }
    }

    pub fn sync_opacity(&self, pct: u8) {
        for (value, item) in &self.opacity_items {
            let _ = item.set_checked(*value == pct);
        }
    }
}

pub fn setup_tray(app: &App) -> tauri::Result<()> {
    let peek_window = MenuItemBuilder::with_id("peek_window", "呼出查看 / 隐藏窗口").build(app)?;
    let refresh = MenuItemBuilder::with_id("refresh_events", "立即同步日程").build(app)?;
    let toggle_card = MenuItemBuilder::with_id("toggle_card", "切换卡片态 / 完整日历").build(app)?;
    let reset_position =
        MenuItemBuilder::with_id("reset_position", "重置窗口位置到主屏居中").build(app)?;

    let mode_desktop = CheckMenuItemBuilder::with_id("mode_desktop", "贴桌面置底（不进任务栏）")
        .checked(true)
        .build(app)?;
    let mode_topmost = CheckMenuItemBuilder::with_id("mode_topmost", "悬浮置顶（不进任务栏）")
        .checked(false)
        .build(app)?;
    let mode_normal = CheckMenuItemBuilder::with_id("mode_normal", "普通窗口模式")
        .checked(false)
        .build(app)?;

    let surface_acrylic = CheckMenuItemBuilder::with_id("surface_acrylic", "毛玻璃磨砂")
        .checked(true)
        .build(app)?;
    let surface_blend = CheckMenuItemBuilder::with_id("surface_wallpaper_blend", "透底融壁纸")
        .checked(false)
        .build(app)?;
    let surface_solid = CheckMenuItemBuilder::with_id("surface_feishu_solid", "飞书原版纯白")
        .checked(false)
        .build(app)?;
    let surface_submenu = SubmenuBuilder::new(app, "桌面质感")
        .item(&surface_acrylic)
        .item(&surface_blend)
        .item(&surface_solid)
        .build()?;

    let zoom_levels: [u8; 5] = [65, 75, 80, 90, 100];
    let mut zoom_items = Vec::new();
    let mut zoom_sub_builder = SubmenuBuilder::new(app, "内容等比缩放");
    for level in zoom_levels {
        let item = CheckMenuItemBuilder::with_id(format!("zoom_{}", level), format!("{}%", level))
            .checked(level == 80)
            .build(app)?;
        zoom_sub_builder = zoom_sub_builder.item(&item);
        zoom_items.push((level, item));
    }
    let zoom_submenu = zoom_sub_builder.build()?;

    let opacity_levels: [u8; 5] = [100, 95, 90, 85, 75];
    let mut opacity_items = Vec::new();
    let mut opacity_sub_builder = SubmenuBuilder::new(app, "整体不透明度");
    for level in opacity_levels {
        let item =
            CheckMenuItemBuilder::with_id(format!("opacity_{}", level), format!("{}%", level))
                .checked(level == 100)
                .build(app)?;
        opacity_sub_builder = opacity_sub_builder.item(&item);
        opacity_items.push((level, item));
    }
    let opacity_submenu = opacity_sub_builder.build()?;

    let quit = MenuItemBuilder::with_id("quit_app", "退出飞书桌面日历").build(app)?;

    let menu = MenuBuilder::new(app)
        .item(&peek_window)
        .item(&refresh)
        .item(&toggle_card)
        .item(&reset_position)
        .separator()
        .item(&mode_desktop)
        .item(&mode_topmost)
        .item(&mode_normal)
        .separator()
        .item(&surface_submenu)
        .item(&zoom_submenu)
        .item(&opacity_submenu)
        .separator()
        .item(&quit)
        .build()?;

    let controls = TrayControls {
        mode_desktop,
        mode_normal,
        mode_topmost,
        surface_acrylic,
        surface_blend,
        surface_solid,
        zoom_items,
        opacity_items,
        current_mode: Mutex::new(WindowLayerMode::Desktop),
    };
    app.manage(controls);

    let mut builder = TrayIconBuilder::with_id("main-tray")
        .tooltip("飞书桌面日历 · 单击呼出查看")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app_handle, event| {
            let id = event.id().as_ref();
            match id {
                "peek_window" => {
                    if let Some(win) = app_handle.get_webview_window("main") {
                        if win.is_visible().unwrap_or(false) && win.is_focused().unwrap_or(false) {
                            let _ = win.hide();
                        } else {
                            bring_window_for_peek(&win);
                        }
                    }
                }
                "refresh_events" => {
                    let _ = app_handle.emit("tray-refresh", ());
                }
                "toggle_card" => {
                    if let Some(win) = app_handle.get_webview_window("main") {
                        bring_window_for_peek(&win);
                    }
                    let _ = app_handle.emit("tray-toggle-card", ());
                }
                "reset_position" => {
                    if let Some(win) = app_handle.get_webview_window("main") {
                        let _ = reset_window_to_primary_center(&win);
                    }
                }
                "mode_desktop" | "mode_normal" | "mode_topmost" => {
                    let mode = match id {
                        "mode_desktop" => WindowLayerMode::Desktop,
                        "mode_topmost" => WindowLayerMode::Topmost,
                        _ => WindowLayerMode::Normal,
                    };
                    if let Some(win) = app_handle.get_webview_window("main") {
                        let _ = apply_window_mode(&win, mode, mode == WindowLayerMode::Desktop);
                    }
                    if let Some(state) = app_handle.try_state::<TrayControls<tauri::Wry>>() {
                        state.sync_mode(mode);
                    }
                    let _ = app_handle.emit("tray-mode-changed", mode.as_str());
                }
                "surface_acrylic" | "surface_wallpaper_blend" | "surface_feishu_solid" => {
                    let surface = match id {
                        "surface_wallpaper_blend" => SurfaceMaterial::WallpaperBlend,
                        "surface_feishu_solid" => SurfaceMaterial::FeishuSolid,
                        _ => SurfaceMaterial::Acrylic,
                    };
                    if let Some(win) = app_handle.get_webview_window("main") {
                        apply_surface_material(&win, surface);
                    }
                    if let Some(state) = app_handle.try_state::<TrayControls<tauri::Wry>>() {
                        state.sync_surface(surface);
                    }
                    let _ = app_handle.emit("tray-surface-changed", surface.as_str());
                }
                "quit_app" => {
                    app_handle.exit(0);
                }
                other if other.starts_with("zoom_") => {
                    if let Ok(pct) = other.trim_start_matches("zoom_").parse::<u8>() {
                        if let Some(state) = app_handle.try_state::<TrayControls<tauri::Wry>>() {
                            state.sync_zoom(pct);
                        }
                        let _ = app_handle.emit("tray-zoom-changed", pct);
                    }
                }
                other if other.starts_with("opacity_") => {
                    if let Ok(pct) = other.trim_start_matches("opacity_").parse::<u8>() {
                        if let Some(state) = app_handle.try_state::<TrayControls<tauri::Wry>>() {
                            state.sync_opacity(pct);
                        }
                        let _ = app_handle.emit("tray-opacity-changed", pct);
                    }
                }
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app_handle = tray.app_handle();
                if let Some(win) = app_handle.get_webview_window("main") {
                    bring_window_for_peek(&win);
                }
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}
