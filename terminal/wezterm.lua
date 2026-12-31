local wezterm = require("wezterm")
local act = wezterm.action
local config = wezterm.config_builder()

-- ============================================================================
-- 1. EVENT VISUAL: AUTO-CENTER, AUTO-SCALE, TOGGLE OPACITY, TAB IKON & STATUS
-- ============================================================================
local last_dims = {}

local function apply_responsive_scale(window)
	local id = tostring(window:window_id())
	local dims = window:get_dimensions()
	local key = dims.pixel_width .. "x" .. dims.pixel_height

	if last_dims[id] == key then
		return
	end
	last_dims[id] = key

	local scale = (dims.dpi or 96) / 96
	local w = dims.pixel_width / scale
	local h = dims.pixel_height / scale

	local overrides = window:get_config_overrides() or {}
	local target_size = nil
	local target_lh = nil

	if w < 950 or h < 580 then
		target_size = 8.5
		target_lh = 1.05
	elseif w < 1350 or h < 800 then
		target_size = 10.0
		target_lh = 1.08
	end

	if overrides.font_size ~= target_size or overrides.line_height ~= target_lh then
		overrides.font_size = target_size
		overrides.line_height = target_lh
		window:set_config_overrides(overrides)
	end
end

-- Otomatis posisikan jendela di tengah layar & terapkan skala saat pertama dibuka
wezterm.on("gui-startup", function(cmd)
	local screen = wezterm.gui.screens().active
	local _, _, window = wezterm.mux.spawn_window(cmd or {})
	local gui_win = window:gui_window()
	apply_responsive_scale(gui_win)

	wezterm.time.call_after(0.05, function()
		local dims = gui_win:get_dimensions()
		gui_win:set_position(
			screen.x + math.floor((screen.width - dims.pixel_width) / 2),
			screen.y + math.floor((screen.height - dims.pixel_height) / 2)
		)
	end)
end)

-- Tetap sesuaikan skala setiap kali ukuran jendela diubah
wezterm.on("window-resized", function(window, _)
	apply_responsive_scale(window)
end)

-- Toggle transparansi (Ctrl + Shift + O)
wezterm.on("toggle-opacity", function(window, _)
	local overrides = window:get_config_overrides() or {}
	if not overrides.window_background_opacity then
		overrides.window_background_opacity = 1.0
		overrides.win32_system_backdrop = "Disable"
	else
		overrides.window_background_opacity = nil
		overrides.win32_system_backdrop = nil
	end
	window:set_config_overrides(overrides)
end)

-- Custom Tab Title dengan ikon otomatis sesuai proses yang berjalan
wezterm.on("format-tab-title", function(tab, _, _, _, _, max_width)
	local process = tab.active_pane.foreground_process_name or ""
	local name = process:match("([^/\\]+)$") or "shell"
	name = name:gsub("%.exe$", ""):lower()

	local icons = {
		pwsh = "󰨊",
		powershell = "󰨊",
		cmd = "",
		bash = "",
		wsl = "",
		cargo = "",
		rustc = "",
		nvim = "",
		vim = "",
		node = "",
		python = "",
		git = "",
	}

	local icon = icons[name] or ""
	local title = string.format(" %d: %s %s ", tab.tab_index + 1, icon, name)
	title = wezterm.truncate_right(title, max_width)

	local bg = tab.is_active and "#cba6f7" or "#313244"
	local fg = tab.is_active and "#11111b" or "#cdd6f4"

	return {
		{ Background = { Color = bg } },
		{ Foreground = { Color = fg } },
		{ Attribute = { Intensity = tab.is_active and "Bold" or "Normal" } },
		{ Text = title },
	}
end)

-- Status bar pojok kanan atas: Leader Indicator + Jam
wezterm.on("update-right-status", function(window, _)
	local elements = {}

	if window:leader_is_active() then
		table.insert(elements, { Background = { Color = "#f9e2af" } })
		table.insert(elements, { Foreground = { Color = "#11111b" } })
		table.insert(elements, { Attribute = { Intensity = "Bold" } })
		table.insert(elements, { Text = " ⚡ LEADER " })
	end

	local time = wezterm.strftime(" 󰥔 %H:%M ")
	table.insert(elements, { Background = { Color = "#313244" } })
	table.insert(elements, { Foreground = { Color = "#89dceb" } })
	table.insert(elements, { Text = time })

	window:set_right_status(wezterm.format(elements))
end)

-- ============================================================================
-- 2. RENDERING & PERFORMA
-- ============================================================================
config.front_end = "OpenGL"
config.max_fps = 120
config.animation_fps = 60
config.scrollback_lines = 10000
config.enable_wayland = false
config.audible_bell = "Disabled"
config.check_for_updates = false

-- ============================================================================
-- 3. SHELL DEFAULT & LAUNCH MENU
-- ============================================================================
config.default_prog = { "pwsh.exe", "-NoLogo" }

config.launch_menu = {
	{ label = "PowerShell 7", args = { "pwsh.exe", "-NoLogo" } },
	{ label = "Windows PowerShell", args = { "powershell.exe", "-NoLogo" } },
	{ label = "Command Prompt (CMD)", args = { "cmd.exe" } },
	{ label = "Git Bash", args = { "C:\\Program Files\\Git\\bin\\bash.exe", "-i", "-l" } },
}

-- ============================================================================
-- 4. FONT & TIPOGRAFI
-- ============================================================================
config.font = wezterm.font_with_fallback({
	{ family = "JetBrainsMono Nerd Font", weight = "Medium" },
	{ family = "CaskaydiaCove Nerd Font", weight = "Medium" },
	{ family = "Cascadia Code", weight = "Medium" },
	"Segoe UI Emoji",
	"Consolas",
})
config.font_size = 14.0
config.line_height = 1.15
config.cell_width = 1.0
config.adjust_window_size_when_changing_font_size = false
config.harfbuzz_features = { "calt=1", "clig=1", "liga=1" }

-- ============================================================================
-- 5. WARNA, TEMA, KURSOR NEON & TRANSPARANSI
-- ============================================================================
config.color_scheme = "Catppuccin Mocha"
config.window_background_opacity = 0.88
config.win32_system_backdrop = "Acrylic"

-- Warna kursor: putih
config.colors = {
	cursor_bg = "#ffffff",
	cursor_fg = "#11111b",
	cursor_border = "#ffffff",
	tab_bar = {
		background = "#181825",
	},
}

config.inactive_pane_hsb = {
	saturation = 0.85,
	brightness = 0.70,
}

-- ============================================================================
-- 6. WINDOW & TAB BAR
-- ============================================================================
config.initial_cols = 110
config.initial_rows = 28
config.window_decorations = "NONE"  -- "RESIZE" memunculkan tombol jendela samar (Acrylic)
config.window_close_confirmation = "AlwaysPrompt"
-- Konfirmasi tutup hanya muncul kalau ada program yang jalan (nvim, node, python, dll).
-- Pane yang cuma berisi shell kosong langsung ditutup tanpa tanya.
config.skip_close_confirmation_for_processes_named = {
	"pwsh.exe", "pwsh", "powershell.exe", "cmd.exe", "conhost.exe", "OpenConsole.exe",
	"bash", "bash.exe", "sh", "zsh", "fish", "nu", "nu.exe", "starship.exe",
}

config.use_fancy_tab_bar = false
config.hide_tab_bar_if_only_one_tab = true
config.tab_bar_at_bottom = false
config.tab_max_width = 28
config.show_tab_index_in_tab_bar = true

config.window_padding = {
	left = 14,
	right = 14,
	top = 12,
	bottom = 10,
}

-- ============================================================================
-- 7. KURSOR NEON BREATHING & SCROLLBAR
-- ============================================================================
config.default_cursor_style = "BlinkingBar"
config.cursor_thickness = "2.5px"
config.cursor_blink_rate = 650
config.cursor_blink_ease_in = "EaseIn"
config.cursor_blink_ease_out = "EaseOut"
config.enable_scroll_bar = false

-- ============================================================================
-- 8. MOUSE & HYPERLINK
-- ============================================================================
config.hyperlink_rules = wezterm.default_hyperlink_rules()

config.mouse_bindings = {
	{
		event = { Down = { streak = 1, button = "Right" } },
		mods = "NONE",
		action = act.PasteFrom("Clipboard"),
	},
	{
		event = { Up = { streak = 1, button = "Left" } },
		mods = "CTRL",
		action = act.OpenLinkAtMouseCursor,
	},
	-- Tahan Alt + Klik Kiri di mana saja untuk menggeser jendela
	{
		event = { Drag = { streak = 1, button = "Left" } },
		mods = "ALT",
		action = act.StartWindowDrag,
	},
}

-- ============================================================================
-- 9. LEADER KEY & KEYBINDINGS
-- ============================================================================
-- Leader = Ctrl + ;  (tidak bisa dikirim aplikasi terminal, jadi tidak bentrok dengan nvim/shell)
config.leader = { key = ";", mods = "CTRL", timeout_milliseconds = 1500 }

config.keys = {
	-- --- Shortcut dengan Leader Key (Ctrl + ;, lalu tombol berikut) ---
	{ key = "|", mods = "LEADER|SHIFT", action = act.SplitHorizontal({ domain = "CurrentPaneDomain" }) },
	{ key = "-", mods = "LEADER", action = act.SplitVertical({ domain = "CurrentPaneDomain" }) },
	{ key = "c", mods = "LEADER", action = act.SpawnTab("CurrentPaneDomain") },
	{ key = "x", mods = "LEADER", action = act.CloseCurrentPane({ confirm = true }) },
	{ key = "z", mods = "LEADER", action = act.TogglePaneZoomState },
	{ key = "Backspace", mods = "LEADER", action = act.SendKey({ key = "Escape" }) },

	-- --- Split Pane (Direct Shortcut) ---
	{ key = "d", mods = "CTRL|SHIFT", action = act.SplitHorizontal({ domain = "CurrentPaneDomain" }) },
	{ key = "e", mods = "CTRL|SHIFT", action = act.SplitVertical({ domain = "CurrentPaneDomain" }) },
	{ key = "w", mods = "CTRL|SHIFT", action = act.CloseCurrentPane({ confirm = true }) },
	{ key = "z", mods = "CTRL|SHIFT", action = act.TogglePaneZoomState },

	-- --- Navigasi Antar Pane (Ctrl + Alt + Panah) ---
	-- Tanpa Ctrl, tombolnya dipakai GlazeWM buat jendela (Alt + Panah pindah fokus, tambah Shift
	-- geser jendela), jadi nggak pernah sampai ke WezTerm. Dengan Ctrl, GlazeWM membiarkannya lewat.
	{ key = "LeftArrow", mods = "CTRL|ALT", action = act.ActivatePaneDirection("Left") },
	{ key = "RightArrow", mods = "CTRL|ALT", action = act.ActivatePaneDirection("Right") },
	{ key = "UpArrow", mods = "CTRL|ALT", action = act.ActivatePaneDirection("Up") },
	{ key = "DownArrow", mods = "CTRL|ALT", action = act.ActivatePaneDirection("Down") },

	-- --- Resize Pane (Ctrl + Alt + Shift + Panah) ---
	-- Ctrl+Shift+Panah sengaja dibiarkan lolos ke Neovim (seleksi per kata ala VS Code).
	-- WezTerm punya shortcut bawaan di tombol ini (pindah pane), jadi dimatikan eksplisit.
	{ key = "LeftArrow", mods = "CTRL|SHIFT", action = act.DisableDefaultAssignment },
	{ key = "RightArrow", mods = "CTRL|SHIFT", action = act.DisableDefaultAssignment },
	{ key = "UpArrow", mods = "CTRL|SHIFT", action = act.DisableDefaultAssignment },
	{ key = "DownArrow", mods = "CTRL|SHIFT", action = act.DisableDefaultAssignment },
	{ key = "LeftArrow", mods = "CTRL|ALT|SHIFT", action = act.AdjustPaneSize({ "Left", 3 }) },
	{ key = "RightArrow", mods = "CTRL|ALT|SHIFT", action = act.AdjustPaneSize({ "Right", 3 }) },
	{ key = "UpArrow", mods = "CTRL|ALT|SHIFT", action = act.AdjustPaneSize({ "Up", 3 }) },
	{ key = "DownArrow", mods = "CTRL|ALT|SHIFT", action = act.AdjustPaneSize({ "Down", 3 }) },

	-- --- Manajemen Tab ---
	{ key = "t", mods = "CTRL|SHIFT", action = act.SpawnTab("CurrentPaneDomain") },
	{ key = "Tab", mods = "CTRL", action = act.ActivateTabRelative(1) },
	{ key = "Tab", mods = "CTRL|SHIFT", action = act.ActivateTabRelative(-1) },

	-- --- Visual & Utilitas ---
	{ key = "o", mods = "CTRL|SHIFT", action = act.EmitEvent("toggle-opacity") },
	{ key = "l", mods = "CTRL|SHIFT", action = act.ShowLauncherArgs({ flags = "LAUNCH_MENU_ITEMS" }) },
	{ key = "p", mods = "CTRL|SHIFT", action = act.ActivateCommandPalette },
	{ key = "f", mods = "CTRL|SHIFT", action = act.Search("CurrentSelectionOrEmptyString") },
	{ key = "Space", mods = "CTRL|SHIFT", action = act.QuickSelect },

	-- --- Ukuran Font & Reload ---
	{ key = "=", mods = "CTRL", action = act.IncreaseFontSize },
	{ key = "-", mods = "CTRL", action = act.DecreaseFontSize },
	{ key = "0", mods = "CTRL", action = act.ResetFontSize },
	{ key = "r", mods = "CTRL|SHIFT", action = act.ReloadConfiguration },
}

-- Loncat langsung ke tab 1 - 9 dengan Ctrl + 1..9
-- (Alt + angka dipakai GlazeWM buat pindah workspace, jadi nggak pernah sampai ke WezTerm)
for i = 1, 9 do
	table.insert(config.keys, {
		key = tostring(i),
		mods = "CTRL",
		action = act.ActivateTab(i - 1),
	})
end

return config
