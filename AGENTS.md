# lark-desk-calendar Agent Collaboration Guide

Welcome to the `lark-desk-calendar` repository.

Before designing or modifying features, please review:
1. [SPEC.md](./SPEC.md) for product boundaries, Tauri v2 + React + TypeScript architecture, and `lark-cli` integration details.
2. [README.md](./README.md) for user setup flow, AI Agent onboarding instructions, and visual fidelity standards.

## Core Design Principles

- **1:1 Native Feishu Calendar Fidelity**: Preserve clean Feishu desktop calendar visual language (`#3370FF` primary accent, `#F54A45` live time line, muted past events, crisp 4px cards with 3px left accent bars). Avoid flashy gradients or unnecessary chrome.
- **Classic Mode Zero Footprint**: Optional AI quick-add features must remain completely hidden unless explicitly enabled and configured by the user in Settings.
- **Windows Desktop Widget Hygiene**:
  - Default launch pins cleanly to desktop without entering the Windows Taskbar or `Alt + Tab` (`WS_EX_TOOLWINDOW` + desktop shell owner).
  - Never flash console windows when invoking `lark-cli` (`CREATE_NO_WINDOW`).
  - Never register autostart entries or background scheduled tasks without explicit user consent.
- **Privacy First**: Never commit real personal calendar screenshots, API keys, or user tokens to Git.
