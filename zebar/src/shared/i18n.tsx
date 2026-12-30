import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

/**
 * UI language: English or Indonesian, never mixed. Picked in the system panel.
 *
 * The bar and the toast widget are separate windows that don't share storage, so the bar
 * owns the setting and broadcasts it as a Tauri event; the toast widget asks for it on
 * start and keeps its own copy for the next start.
 */
export type Lang = 'en' | 'id';
export const LANGS: Lang[] = ['en', 'id'];
const DEFAULT_LANG: Lang = 'id';
const STORAGE_KEY = 'windland:lang';
const EVENT = 'windland:lang';
const REQUEST_EVENT = 'windland:lang-request';

/** Locale for dates and times. */
export const LOCALES: Record<Lang, string> = { en: 'en-GB', id: 'id-ID' };

const en = {
  // Bar
  'bar.openDashboard': 'Open dashboard',
  'bar.systemDetails': 'System details',
  'bar.nowPlaying': 'Now playing',
  'bar.unknownTrack': 'Unknown',
  'bar.timer': 'Timer',
  'bar.openFocus': 'Open Focus',
  'bar.paused': 'paused',
  'bar.netSpeed': 'Internet speed (download / upload per second)',
  'bar.workspace': 'Workspace {name}',
  'bar.battery': 'Battery',
  'bar.last5min': '{label} (last 5 min)',
  'bar.quiet': 'quiet',
  'bar.quietManual': 'Quiet mode is on: toasts wait until it ends. Click (or alt+shift+q) to turn it off',
  'bar.quietFullscreen': 'Quiet while a fullscreen app has focus: toasts wait until it ends',
  'bar.quietFocus': 'Quiet during the focus period: toasts wait until it ends',
  'bar.game': 'game',
  'bar.quietGame': 'Game mode for {game}: GlazeWM pauses while the game is in front, toasts wait until it closes',

  // Calendar and events
  'calendar.title': 'Calendar',
  'calendar.backToToday': 'Back to today',
  'calendar.prevMonth': 'Previous month',
  'calendar.nextMonth': 'Next month',
  'calendar.dayEvents': '{day}, {count} events',
  'calendar.eventCount': '{count} events',
  'calendar.oneEvent': '1 event',
  'calendar.free': 'Free',
  'calendar.noEvents': 'No events.',
  'calendar.loading': 'Loading calendar…',
  'calendar.notConfigured': 'Google Calendar is not connected. Save its iCal address in',
  'calendar.failed': 'Calendar failed to load: {message}',
  'calendar.allDay': 'All day',
  'calendar.more': '+{count} more',
  'calendar.pin': 'Show this event next to the clock',
  'calendar.unpin': 'Stop showing it next to the clock',
  'calendar.join': 'Join',
  'calendar.joinTitle': 'Open the meeting link',
  'calendar.ongoing': 'happening now',
  'calendar.inMinutes': 'in {minutes} min',

  // Dashboard
  'dashboard.pageOverview': 'Overview',
  'dashboard.pageCalendar': 'Calendar',
  'dashboard.pageFocus': 'Focus',
  'dashboard.page': 'Page {n}',
  'workspaces.title': 'Workspaces',
  'workspaces.goTo': 'Go to workspace {name}',
  'workspaces.minimized': '{title} (minimized)',
  'workspaces.empty': 'Empty',
  'dashboard.pages': 'Dashboard pages',

  // Notifications
  'notifications.title': 'Notifications',
  'notifications.clear': 'Clear',
  'notifications.clearHint': 'Hide all from the dashboard (Windows keeps them)',
  'notifications.loading': 'Loading…',
  'notifications.none': 'No notifications.',
  'notifications.noDatabase': "Windows' notification database was not found.",
  'notifications.unsupported': 'The notification database format changed (probably a Windows update).',
  'notifications.unreadable': 'Notifications could not be read: {reason}',
  'notifications.openLink': 'Open link',
  'notifications.openApp': 'Open {app}',
  'notifications.hide': 'Hide',
  'notifications.hideHint': 'Hide from the dashboard',
  'notifications.showAll': 'Show all ({count})',
  'notifications.showLess': 'Show less',
  'time.justNow': 'just now',
  'time.minutesAgo': '{n} min ago',
  'time.hoursAgo': '{n} h ago',
  'time.yesterday': 'yesterday',

  // Weather
  'weather.clear': 'Clear',
  'weather.cloudy': 'Cloudy',
  'weather.lightRain': 'Drizzle',
  'weather.heavyRain': 'Rain',
  'weather.snow': 'Snow',
  'weather.thunder': 'Thunderstorm',
  'weather.wind': '{label}, wind {speed} km/h',

  // System panel
  'system.title': 'System',
  'system.battery': 'Battery',
  'system.cores': '{cores} cores / {threads} threads',
  'system.storage': 'Storage',
  'system.freeOfTotal': 'Free / total',
  'system.language': 'Language',

  // Media
  'media.nowPlaying': 'Now playing',
  'media.volume': 'Volume',
  'media.appVolume': '{app} volume',
  'media.mute': 'Mute',
  'media.unmute': 'Unmute',
  'media.position': 'Playback position',
  'media.noSeek': 'This player does not allow seeking',
  'media.previous': 'Previous',
  'media.next': 'Next',
  'media.play': 'Play',
  'media.pause': 'Pause',
  'media.nothing': 'Nothing is playing.',
  'media.mixer': 'Other apps',
  'media.switchApp': 'Switch to {app}',

  // Focus page
  'focus.title': 'Focus',
  'focus.pomodoro': 'Pomodoro',
  'focus.timer': 'Timer',
  'focus.stopwatch': 'Stopwatch',
  'focus.hm': '{h}h {m}m',
  'apptime.title': 'Today',
  'apptime.total': '{time} in use',
  'apptime.inUse': 'in use',
  'apptime.most': 'Most time',
  'apptime.started': 'First use',
  'apptime.apps': 'Apps used',
  'apptime.other': 'Other',
  'apptime.otherCount': '{n} other apps',
  'apptime.empty': 'Time per app shows up after a minute of use.',
  'apptime.weekTitle': 'Last 7 days',
  'apptime.today': 'Today',
  'apptime.week': '7 days',
  'apptime.weekTotal': 'Total',
  'apptime.perDay': 'Per day',
  'apptime.busiest': 'Busiest day',
  'focus.m': '{m}m',
  'focus.focus': 'Focus',
  'focus.break': 'Break',
  'focus.longBreak': 'Long break',
  'focus.paused': 'Paused',
  'focus.length': 'Focus length',
  'focus.cycle': '{done} of {total} sessions before the long break',
  'focus.note': 'Break {short} min, every {cycle} sessions {long} min.',
  'focus.sessionsToday': '{count} sessions done today · ',
  'focus.skipToBreak': 'Skip to the break',
  'focus.skipBreak': 'Skip the break',
  'focus.skip': 'Skip',
  'focus.restart': 'Restart',
  'focus.cancel': 'Cancel',
  'focus.reset': 'Reset',
  'focus.start': 'Start',
  'focus.pause': 'Pause',
  'focus.resume': 'Resume',
  'focus.minus': 'One minute less',
  'focus.plus': 'One minute more',
  'focus.minutes': '{n} min',
  'focus.timerOf': '{n} min timer',
  'focus.oneHour': '1h',
  'focus.lap': 'Lap',
  'focus.lapN': 'Lap {n}',
  'focus.doneTimer': '{n} min timer done',
  'focus.doneFocus': 'Focus done, {n} min break',
  'focus.doneBreak': 'Break over',

  // Cheatsheet
  'keys.title': 'Shortcuts',
  'keys.close': 'to close',
  'keys.or': 'or',
  'keys.loading': 'Loading…',
  'keys.unreadable': 'Could not read the GlazeWM config ({error}).',
  'keys.section.Apps': 'Apps',
  'keys.section.Focus': 'Focus',
  'keys.section.Move window': 'Move window',
  'keys.section.Window state': 'Window state',
  'keys.section.WM control': 'WM control',
  'keys.section.Workspaces': 'Workspaces',
  'keys.dir.left': 'left',
  'keys.dir.right': 'right',
  'keys.dir.up': 'up',
  'keys.dir.down': 'down',
  'keys.moveFollow': 'Move window to workspace {n} (and follow)',
  'keys.goWorkspace': 'Go to workspace {n}',
  'keys.moveWorkspace': 'Move window to workspace {n}',
  'keys.focusDir': 'Focus {dir} (or arrow keys)',
  'keys.moveDir': 'Move window {dir} (or arrow keys)',
  'keys.zoom': 'Zoom: window alone below the bar',
  'keys.retile': 'Tile all floating windows (again = undo)',
  'keys.terminal': 'Open terminal (WezTerm)',
  'keys.quiet': 'Quiet mode on/off',
  'keys.colorPicker': 'Pick a color on screen',
  'keys.launcher': 'Launcher: apps, projects, windows, commands',
  'launcher.placeholder': 'Search apps, projects, windows and commands',
  'launcher.recent': 'Used lately',
  'launcher.projects': 'Recent projects',
  'launcher.clips': 'Clipboard history',
  'launcher.notes': 'Quick notes',
  'launcher.noNotes': 'Type a note, Enter keeps it',
  'launcher.noteNew': 'New note',
  'launcher.kindNote': 'Note \u00b7 {ago}',
  'launcher.save': 'Save',
  'launcher.noteSaved': 'Note saved',
  'launcher.noteDeleted': 'Note deleted',
  'launcher.noteTooLong': 'Too long for one note',
  'launcher.notePickFirst': 'Pick a saved note first (arrow keys)',
  'launcher.deleteNote': 'Delete note',
  'launcher.cmd.timer': 'Quick timer',
  'launcher.cmd.downloads': 'Recent downloads',
  'launcher.cmd.kill': 'Close a stuck app',
  'launcher.cmd.output': 'Sound output',
  'launcher.cmd.ci': 'GitHub CI status',
  'launcher.loading': 'Loading\u2026',
  'launcher.timers': 'Timers',
  'launcher.timerNew': 'Start timer',
  'launcher.timerHint': 'Type a time, e.g. 10m check render',
  'launcher.timerLeft': '{left} left of {total}',
  'launcher.timerUnnamed': 'Timer',
  'launcher.timerStarted': 'Timer set, it rings at {time}',
  'launcher.timerCancelled': 'Timer cancelled',
  'launcher.startTimer': 'Start',
  'launcher.cancel': 'cancel',
  'launcher.downloads': 'Downloads',
  'launcher.noDownloads': 'Nothing in Downloads',
  'launcher.kindDownload': '{size} \u00b7 {ago}',
  'launcher.kindDownloadFolder': 'Folder \u00b7 {ago}',
  'launcher.showInFolder': 'show in folder',
  'launcher.running': 'Running apps',
  'launcher.noRunning': 'No app with that name is running',
  'launcher.kindRunning': '{count} process(es)',
  'launcher.kindRunningWindow': '{count} process(es) \u00b7 has a window',
  'launcher.forceClose': 'Force close',
  'launcher.killConfirm': 'Press Enter again to force close {name}',
  'launcher.killedApp': '{name} closed',
  'launcher.killAppFailed': 'Could not close {name}. {reason}',
  'launcher.outputs': 'Sound output',
  'launcher.outputCurrent': 'In use now',
  'launcher.outputOther': 'Sound device',
  'launcher.use': 'Use',
  'launcher.outputSet': 'Sound now plays through {name}',
  'launcher.outputFailed': 'Could not switch. {reason}',
  'launcher.ci': 'GitHub Actions',
  'launcher.ciLoading': 'Checking GitHub\u2026',
  'launcher.noCi': 'No CI runs in your recent repos',
  'launcher.kindCi': '{repo} \u00b7 {branch} \u00b7 {state} \u00b7 {ago}',
  'launcher.ciState.success': 'passed',
  'launcher.ciState.failure': 'failed',
  'launcher.ciState.running': 'running',
  'launcher.ciState.queued': 'queued',
  'launcher.ciState.cancelled': 'cancelled',
  'launcher.ciState.other': 'other',
  'launcher.openGithub': 'Open',
  'launcher.cmd.updates': 'App updates (winget)',
  'launcher.cmd.web': 'Search the web (g, yt, gh, npm)',
  'launcher.web': 'Web search',
  'launcher.searchOn': 'Search on {site}',
  'launcher.updates': 'App updates',
  'launcher.updatesLoading': 'Asking winget\u2026 (a few seconds)',
  'launcher.noUpdates': 'Every app is up to date',
  'launcher.kindUpdate': '{from} \u2192 {to} \u00b7 {id}',
  'launcher.updateAll': 'Update all ({n} apps)',
  'launcher.updateInTerminal': 'Runs in a terminal, installers may ask you something',
  'launcher.update': 'Update',
  'launcher.cmd.repos': 'Unpushed repos',
  'launcher.cmd.dev': 'Running dev servers',
  'launcher.repos': 'Repos with work not pushed',
  'launcher.reposLoading': 'Checking repos…',
  'launcher.noRepos': 'Every repo is committed and pushed',
  'launcher.repoChanged': '{n} changed',
  'launcher.repoUntracked': '{n} new',
  'launcher.repoAhead': '{n} to push',
  'launcher.repoUnpublished': 'branch not on the remote',
  'launcher.repoBehind': '{n} behind',
  'launcher.openTerminal': 'Terminal',
  'launcher.openEditor': 'Open in editor',
  'launcher.devServers': 'Dev servers',
  'launcher.noDev': 'No dev server is running',
  'launcher.kindDev': 'localhost:{port} · {process} · {where}',
  'launcher.delete': 'delete',
  'launcher.cmd.notes': 'Quick notes',
  'launcher.cmd.color': 'Pick a color on screen',
  'launcher.ports': 'Ports in use',
  'launcher.noPorts': 'No port like that in use',
  'launcher.kindPort': 'pid {pid} \u00b7 {address}',
  'launcher.kill': 'Stop',
  'launcher.killed': 'Stopped {process}, port {port} is free',
  'launcher.killFailed': 'Could not stop {process}. {reason}',
  'launcher.cmd.ports': 'Ports in use (stop a dev server)',
  'launcher.clipsPlaceholder': 'Search what you copied (esc goes back)',
  'launcher.kindClip': 'Copied {ago}',
  'launcher.kindSecret': 'Secret, hidden \u00b7 copied {ago} \u00b7 gone after 30 min',
  'launcher.copy': 'Copy',
  'launcher.agoNow': 'just now',
  'launcher.agoMin': '{n} min ago',
  'launcher.agoHour': '{n} h ago',
  'launcher.agoDay': '{n} days ago',
  'launcher.cmd.clipboard': 'Clipboard history',
  'launcher.cmd.clipboardClear': 'Clear clipboard history',
  'launcher.kindFlp': 'FL Studio · {where}',
  'launcher.kindRepo': 'Repo · {where} · {editor}',
  'launcher.windows': 'Open windows',
  'launcher.empty': 'Nothing found',
  'launcher.start': 'Type to search',
  'launcher.kindApp': 'App',
  'launcher.kindWindow': '{app} · workspace {workspace}',
  'launcher.open': 'Open',
  'launcher.switch': 'Switch',
  'launcher.run': 'Run',
  'launcher.move': 'move',
  'launcher.pick': 'open',
  'launcher.cmd.quiet': 'Quiet mode on/off',
  'launcher.cmd.zoom': 'Zoom the window',
  'launcher.cmd.retile': 'Retile this workspace',
  'launcher.cmd.layoutSave': 'Save the window layout',
  'launcher.cmd.layoutRestore': 'Restore the window layout',
  'launcher.cmd.cheatsheet': 'Keyboard shortcuts',
  'launcher.cmd.reload': 'Reload GlazeWM and the bar',
  'keys.run': 'Run {program}',
  'keys.close-window': 'Close window',
  'keys.toggleFloating': 'Floating / tiling',
  'keys.fullscreen': 'Real fullscreen (covers the bar)',
  'keys.tilingDirection': 'Flip tiling direction',
  'keys.minimize': 'Minimize',
  'keys.reload': 'Reload config + restart bar',
  'keys.redraw': 'Redraw all windows',
  'keys.pause': 'Pause / resume GlazeWM',
  'keys.exit': 'Quit GlazeWM',
  'keys.nextWorkspace': 'Next active workspace',
  'keys.prevWorkspace': 'Previous active workspace',
  'keys.recentWorkspace': 'Last workspace',
  'keys.resize': 'Resize mode (h j k l, Esc to leave)',
  'keys.cheatsheet': 'This cheatsheet',

  // Toasts
  'toast.close': 'Close',
  'toast.colorCopied': 'Color copied',
  'toast.timer': 'Timer',
  'toast.timerDone': "Time's up",
  'toast.timerAfter': 'After {time}',
  'toast.nowPlaying': 'Now playing',
  'toast.eyeBreak': 'Eye break',
  'toast.lookAway': 'Look at something far away for {n} s',
  'toast.backToWork': 'Nice, back to it',
  'toast.eyeHint': '20 minutes on screen. Look ~6 m away and blink a few times.',
  'toast.ok': 'OK',
  'toast.snooze': 'Pause 1 hour',
  'toast.meeting': 'Starting soon',
  'toast.heldTitle': 'While you were busy',
  'toast.heldCount': '{count} notification(s): {apps}',
  'toast.heldNewest': 'Newest: {title}',
};

export type Key = keyof typeof en;

const id: Record<Key, string> = {
  'bar.openDashboard': 'Buka dashboard',
  'bar.systemDetails': 'Detail sistem',
  'bar.nowPlaying': 'Sedang diputar',
  'bar.unknownTrack': 'Tanpa judul',
  'bar.timer': 'Timer',
  'bar.openFocus': 'Buka Fokus',
  'bar.paused': 'dijeda',
  'bar.netSpeed': 'Kecepatan internet (unduh / unggah per detik)',
  'bar.workspace': 'Workspace {name}',
  'bar.battery': 'Baterai',
  'bar.last5min': '{label} (5 menit terakhir)',
  'bar.quiet': 'tenang',
  'bar.quietManual': 'Mode tenang nyala: toast ditahan sampai selesai. Klik (atau alt+shift+q) buat matiin',
  'bar.quietFullscreen': 'Tenang selama app fullscreen: toast ditahan sampai selesai',
  'bar.quietFocus': 'Tenang selama waktu fokus: toast ditahan sampai selesai',
  'bar.game': 'game',
  'bar.quietGame': 'Mode game buat {game}: GlazeWM berhenti selama game di depan, toast ditahan sampai game ditutup',

  'calendar.title': 'Kalender',
  'calendar.backToToday': 'Kembali ke hari ini',
  'calendar.prevMonth': 'Bulan sebelumnya',
  'calendar.nextMonth': 'Bulan berikutnya',
  'calendar.dayEvents': '{day}, {count} acara',
  'calendar.eventCount': '{count} acara',
  'calendar.oneEvent': '1 acara',
  'calendar.free': 'Kosong',
  'calendar.noEvents': 'Tidak ada acara.',
  'calendar.loading': 'Memuat kalender…',
  'calendar.notConfigured': 'Google Calendar belum terhubung. Simpan alamat iCal-nya di',
  'calendar.failed': 'Kalender gagal dimuat: {message}',
  'calendar.allDay': 'Seharian',
  'calendar.more': '+{count} lainnya',
  'calendar.pin': 'Tampilkan acara ini di samping jam',
  'calendar.unpin': 'Berhenti tampil di samping jam',
  'calendar.join': 'Gabung',
  'calendar.joinTitle': 'Buka link meeting',
  'calendar.ongoing': 'sedang berlangsung',
  'calendar.inMinutes': '{minutes} mnt lagi',

  'dashboard.pageOverview': 'Ringkasan',
  'dashboard.pageCalendar': 'Kalender',
  'dashboard.pageFocus': 'Fokus',
  'dashboard.page': 'Halaman {n}',
  'workspaces.title': 'Workspace',
  'workspaces.goTo': 'Ke workspace {name}',
  'workspaces.minimized': '{title} (diminimize)',
  'workspaces.empty': 'Kosong',
  'dashboard.pages': 'Halaman dashboard',

  'notifications.title': 'Notifikasi',
  'notifications.clear': 'Bersihkan',
  'notifications.clearHint': 'Sembunyikan semua dari dashboard (tetap ada di Windows)',
  'notifications.loading': 'Memuat…',
  'notifications.none': 'Tidak ada notifikasi.',
  'notifications.noDatabase': 'Database notifikasi Windows tidak ditemukan.',
  'notifications.unsupported': 'Format database notifikasi berubah (kemungkinan karena update Windows).',
  'notifications.unreadable': 'Notifikasi tidak bisa dibaca: {reason}',
  'notifications.openLink': 'Buka tautan',
  'notifications.openApp': 'Buka {app}',
  'notifications.hide': 'Sembunyikan',
  'notifications.hideHint': 'Sembunyikan dari dashboard',
  'notifications.showAll': 'Lihat semua ({count})',
  'notifications.showLess': 'Tampilkan lebih sedikit',
  'time.justNow': 'baru saja',
  'time.minutesAgo': '{n} mnt lalu',
  'time.hoursAgo': '{n} jam lalu',
  'time.yesterday': 'kemarin',

  'weather.clear': 'Cerah',
  'weather.cloudy': 'Berawan',
  'weather.lightRain': 'Gerimis',
  'weather.heavyRain': 'Hujan',
  'weather.snow': 'Salju',
  'weather.thunder': 'Badai petir',
  'weather.wind': '{label}, angin {speed} km/j',

  'system.title': 'Sistem',
  'system.battery': 'Baterai',
  'system.cores': '{cores} core / {threads} thread',
  'system.storage': 'Penyimpanan',
  'system.freeOfTotal': 'Sisa / total',
  'system.language': 'Bahasa',

  'media.nowPlaying': 'Sedang diputar',
  'media.volume': 'Volume',
  'media.appVolume': 'Volume {app}',
  'media.mute': 'Bisukan',
  'media.unmute': 'Bunyikan',
  'media.position': 'Posisi lagu',
  'media.noSeek': 'Pemutar ini tidak bisa digeser',
  'media.previous': 'Sebelumnya',
  'media.next': 'Berikutnya',
  'media.play': 'Putar',
  'media.pause': 'Jeda',
  'media.nothing': 'Tidak ada yang diputar.',
  'media.mixer': 'App lain',
  'media.switchApp': 'Ganti ke {app}',

  'focus.title': 'Fokus',
  'focus.pomodoro': 'Pomodoro',
  'focus.timer': 'Timer',
  'focus.stopwatch': 'Stopwatch',
  'focus.hm': '{h}j {m}m',
  'apptime.title': 'Hari ini',
  'apptime.total': '{time} dipakai',
  'apptime.inUse': 'dipakai',
  'apptime.most': 'Paling lama',
  'apptime.started': 'Mulai aktif',
  'apptime.apps': 'App dipakai',
  'apptime.other': 'Lainnya',
  'apptime.otherCount': '{n} app lainnya',
  'apptime.empty': 'Waktu per app muncul setelah semenit dipakai.',
  'apptime.weekTitle': '7 hari terakhir',
  'apptime.today': 'Hari ini',
  'apptime.week': '7 hari',
  'apptime.weekTotal': 'Total',
  'apptime.perDay': 'Rata-rata sehari',
  'apptime.busiest': 'Paling sibuk',
  'focus.m': '{m}m',
  'focus.focus': 'Fokus',
  'focus.break': 'Istirahat',
  'focus.longBreak': 'Istirahat panjang',
  'focus.paused': 'Dijeda',
  'focus.length': 'Lama fokus',
  'focus.cycle': '{done} dari {total} sesi sebelum istirahat panjang',
  'focus.note': 'Istirahat {short} mnt, tiap {cycle} sesi {long} mnt.',
  'focus.sessionsToday': '{count} sesi selesai hari ini · ',
  'focus.skipToBreak': 'Lewati ke istirahat',
  'focus.skipBreak': 'Lewati istirahat',
  'focus.skip': 'Lewati',
  'focus.restart': 'Ulang',
  'focus.cancel': 'Batal',
  'focus.reset': 'Reset',
  'focus.start': 'Mulai',
  'focus.pause': 'Jeda',
  'focus.resume': 'Lanjut',
  'focus.minus': 'Kurangi 1 menit',
  'focus.plus': 'Tambah 1 menit',
  'focus.minutes': '{n} mnt',
  'focus.timerOf': 'Timer {n} mnt',
  'focus.oneHour': '1j',
  'focus.lap': 'Lap',
  'focus.lapN': 'Lap {n}',
  'focus.doneTimer': 'Timer {n} mnt selesai',
  'focus.doneFocus': 'Fokus selesai, istirahat {n} mnt',
  'focus.doneBreak': 'Istirahat selesai',

  'keys.title': 'Shortcut',
  'keys.close': 'untuk tutup',
  'keys.or': 'atau',
  'keys.loading': 'Memuat…',
  'keys.unreadable': 'Config GlazeWM tidak terbaca ({error}).',
  'keys.section.Apps': 'Aplikasi',
  'keys.section.Focus': 'Fokus',
  'keys.section.Move window': 'Pindah window',
  'keys.section.Window state': 'Status window',
  'keys.section.WM control': 'Kontrol WM',
  'keys.section.Workspaces': 'Workspace',
  'keys.dir.left': 'kiri',
  'keys.dir.right': 'kanan',
  'keys.dir.up': 'atas',
  'keys.dir.down': 'bawah',
  'keys.moveFollow': 'Pindah window ke workspace {n} (ikut)',
  'keys.goWorkspace': 'Ke workspace {n}',
  'keys.moveWorkspace': 'Pindah window ke workspace {n}',
  'keys.focusDir': 'Fokus ke {dir} (atau panah)',
  'keys.moveDir': 'Pindah window ke {dir} (atau panah)',
  'keys.zoom': 'Zoom: window sendirian di bawah bar',
  'keys.retile': 'Tiling semua window floating (lagi = balikin)',
  'keys.terminal': 'Buka terminal (WezTerm)',
  'keys.quiet': 'Mode tenang nyala/mati',
  'keys.colorPicker': 'Ambil warna di layar',
  'keys.launcher': 'Launcher: app, project, jendela, perintah',
  'launcher.placeholder': 'Cari app, project, jendela, dan perintah',
  'launcher.recent': 'Sering dipakai',
  'launcher.projects': 'Project terakhir',
  'launcher.clips': 'Riwayat clipboard',
  'launcher.notes': 'Catatan cepat',
  'launcher.noNotes': 'Ketik catatannya, Enter buat nyimpen',
  'launcher.noteNew': 'Catatan baru',
  'launcher.kindNote': 'Catatan \u00b7 {ago}',
  'launcher.save': 'Simpan',
  'launcher.noteSaved': 'Catatan kesimpen',
  'launcher.noteDeleted': 'Catatan dihapus',
  'launcher.noteTooLong': 'Kepanjangan buat satu catatan',
  'launcher.notePickFirst': 'Pilih dulu catatannya pakai panah',
  'launcher.deleteNote': 'Hapus catatan',
  'launcher.cmd.timer': 'Timer cepat',
  'launcher.cmd.downloads': 'Download terbaru',
  'launcher.cmd.kill': 'Tutup app yang macet',
  'launcher.cmd.output': 'Output suara',
  'launcher.cmd.ci': 'Status CI GitHub',
  'launcher.loading': 'Bentar\u2026',
  'launcher.timers': 'Timer',
  'launcher.timerNew': 'Mulai timer',
  'launcher.timerHint': 'Ketik waktunya, misal 10m cek render',
  'launcher.timerLeft': 'sisa {left} dari {total}',
  'launcher.timerUnnamed': 'Timer',
  'launcher.timerStarted': 'Timer jalan, bunyi jam {time}',
  'launcher.timerCancelled': 'Timer dibatalin',
  'launcher.startTimer': 'Mulai',
  'launcher.cancel': 'batal',
  'launcher.downloads': 'Download',
  'launcher.noDownloads': 'Folder Download kosong',
  'launcher.kindDownload': '{size} \u00b7 {ago}',
  'launcher.kindDownloadFolder': 'Folder \u00b7 {ago}',
  'launcher.showInFolder': 'buka foldernya',
  'launcher.running': 'App yang jalan',
  'launcher.noRunning': 'Nggak ada app itu yang jalan',
  'launcher.kindRunning': '{count} proses',
  'launcher.kindRunningWindow': '{count} proses \u00b7 ada window',
  'launcher.forceClose': 'Tutup paksa',
  'launcher.killConfirm': 'Enter sekali lagi buat nutup paksa {name}',
  'launcher.killedApp': '{name} udah ditutup',
  'launcher.killAppFailed': '{name} nggak bisa ditutup. {reason}',
  'launcher.outputs': 'Output suara',
  'launcher.outputCurrent': 'Lagi dipakai',
  'launcher.outputOther': 'Device suara',
  'launcher.use': 'Pakai',
  'launcher.outputSet': 'Suara sekarang lewat {name}',
  'launcher.outputFailed': 'Gagal pindah. {reason}',
  'launcher.ci': 'GitHub Actions',
  'launcher.ciLoading': 'Lagi ngecek GitHub\u2026',
  'launcher.noCi': 'Nggak ada CI di repo terbaru lu',
  'launcher.kindCi': '{repo} \u00b7 {branch} \u00b7 {state} \u00b7 {ago}',
  'launcher.ciState.success': 'lulus',
  'launcher.ciState.failure': 'gagal',
  'launcher.ciState.running': 'jalan',
  'launcher.ciState.queued': 'ngantri',
  'launcher.ciState.cancelled': 'dibatalin',
  'launcher.ciState.other': 'lainnya',
  'launcher.openGithub': 'Buka',
  'launcher.cmd.updates': 'Update app (winget)',
  'launcher.cmd.web': 'Cari di web (g, yt, gh, npm)',
  'launcher.web': 'Cari di web',
  'launcher.searchOn': 'Cari di {site}',
  'launcher.updates': 'Update app',
  'launcher.updatesLoading': 'Lagi nanya winget\u2026 (beberapa detik)',
  'launcher.noUpdates': 'Semua app udah versi terbaru',
  'launcher.kindUpdate': '{from} \u2192 {to} \u00b7 {id}',
  'launcher.updateAll': 'Update semua ({n} app)',
  'launcher.updateInTerminal': 'Jalan di terminal, installer-nya mungkin nanya sesuatu',
  'launcher.update': 'Update',
  'launcher.cmd.repos': 'Repo belum ke-push',
  'launcher.cmd.dev': 'Dev server yang jalan',
  'launcher.repos': 'Repo yang belum ke-push',
  'launcher.reposLoading': 'Ngecek repo…',
  'launcher.noRepos': 'Semua repo udah di-commit dan ke-push',
  'launcher.repoChanged': '{n} file berubah',
  'launcher.repoUntracked': '{n} file baru',
  'launcher.repoAhead': '{n} commit belum ke-push',
  'launcher.repoUnpublished': 'branch belum ada di remote',
  'launcher.repoBehind': 'ketinggalan {n}',
  'launcher.openTerminal': 'Buka terminal',
  'launcher.openEditor': 'Buka di editor',
  'launcher.devServers': 'Dev server',
  'launcher.noDev': 'Nggak ada dev server yang jalan',
  'launcher.kindDev': 'localhost:{port} · {process} · {where}',
  'launcher.delete': 'hapus',
  'launcher.cmd.notes': 'Catatan cepat',
  'launcher.cmd.color': 'Ambil warna di layar',
  'launcher.ports': 'Port yang dipakai',
  'launcher.noPorts': 'Nggak ada port itu yang dipakai',
  'launcher.kindPort': 'pid {pid} \u00b7 {address}',
  'launcher.kill': 'Matiin',
  'launcher.killed': '{process} udah dimatiin, port {port} kosong',
  'launcher.killFailed': '{process} nggak bisa dimatiin. {reason}',
  'launcher.cmd.ports': 'Port yang dipakai (matiin dev server)',
  'launcher.clipsPlaceholder': 'Cari yang pernah di-copy (esc buat balik)',
  'launcher.kindClip': 'Di-copy {ago}',
  'launcher.kindSecret': 'Rahasia, disembunyiin \u00b7 di-copy {ago} \u00b7 hilang setelah 30 menit',
  'launcher.copy': 'Salin',
  'launcher.agoNow': 'barusan',
  'launcher.agoMin': '{n} menit lalu',
  'launcher.agoHour': '{n} jam lalu',
  'launcher.agoDay': '{n} hari lalu',
  'launcher.cmd.clipboard': 'Riwayat clipboard',
  'launcher.cmd.clipboardClear': 'Hapus riwayat clipboard',
  'launcher.kindFlp': 'FL Studio · {where}',
  'launcher.kindRepo': 'Repo · {where} · {editor}',
  'launcher.windows': 'Jendela terbuka',
  'launcher.empty': 'Nggak ketemu',
  'launcher.start': 'Ketik buat cari',
  'launcher.kindApp': 'App',
  'launcher.kindWindow': '{app} · workspace {workspace}',
  'launcher.open': 'Buka',
  'launcher.switch': 'Pindah',
  'launcher.run': 'Jalankan',
  'launcher.move': 'pilih',
  'launcher.pick': 'buka',
  'launcher.cmd.quiet': 'Mode tenang nyala/mati',
  'launcher.cmd.zoom': 'Zoom jendela',
  'launcher.cmd.retile': 'Rapikan workspace ini',
  'launcher.cmd.layoutSave': 'Simpan tata letak jendela',
  'launcher.cmd.layoutRestore': 'Pulihkan tata letak jendela',
  'launcher.cmd.cheatsheet': 'Daftar shortcut',
  'launcher.cmd.reload': 'Muat ulang GlazeWM dan bar',
  'keys.run': 'Jalankan {program}',
  'keys.close-window': 'Tutup window',
  'keys.toggleFloating': 'Floating / tiling',
  'keys.fullscreen': 'Fullscreen asli (menutup bar)',
  'keys.tilingDirection': 'Balik arah tiling',
  'keys.minimize': 'Minimize',
  'keys.reload': 'Reload config + restart bar',
  'keys.redraw': 'Gambar ulang semua window',
  'keys.pause': 'Jeda / lanjut GlazeWM',
  'keys.exit': 'Keluar dari GlazeWM',
  'keys.nextWorkspace': 'Workspace aktif berikutnya',
  'keys.prevWorkspace': 'Workspace aktif sebelumnya',
  'keys.recentWorkspace': 'Workspace terakhir',
  'keys.resize': 'Mode resize (h j k l, Esc untuk keluar)',
  'keys.cheatsheet': 'Cheatsheet ini',

  'toast.close': 'Tutup',
  'toast.colorCopied': 'Warna ke-copy',
  'toast.timer': 'Timer',
  'toast.timerDone': 'Waktu habis',
  'toast.timerAfter': 'Udah {time}',
  'toast.nowPlaying': 'Sedang diputar',
  'toast.eyeBreak': 'Istirahat mata',
  'toast.lookAway': 'Lihat yang jauh selama {n} detik',
  'toast.backToWork': 'Sip, lanjut lagi',
  'toast.eyeHint': '20 menit di layar. Lihat benda sejauh ±6 meter, kedip-kedip.',
  'toast.ok': 'Oke',
  'toast.snooze': 'Jeda 1 jam',
  'toast.meeting': 'Sebentar lagi mulai',
  'toast.heldTitle': 'Selama lu sibuk',
  'toast.heldCount': '{count} notifikasi: {apps}',
  'toast.heldNewest': 'Terbaru: {title}',
};

const DICTIONARIES: Record<Lang, Record<Key, string>> = { en, id };

export type Translate = (key: Key, vars?: Record<string, string | number>) => string;

export function translator(lang: Lang): Translate {
  return (key, vars) => DICTIONARIES[lang][key].replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name] ?? `{${name}}`));
}

/** Looks up a key that may not exist (e.g. a section title from the GlazeWM config). */
export function hasKey(key: string): key is Key {
  return key in en;
}

function loadLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === 'en' || saved === 'id' ? saved : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
}

function saveLang(lang: Lang) {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // keeps working in memory
  }
}

/** Tauri's event bus between the bar and the toast widget; absent in the browser preview. */
async function events() {
  try {
    return await import('@tauri-apps/api/event');
  } catch {
    return null;
  }
}

interface LangContextValue {
  lang: Lang;
  locale: string;
  t: Translate;
  setLang: (lang: Lang) => void;
}

const LangContext = createContext<LangContextValue | null>(null);

/**
 * `owner` (the bar) answers language requests and broadcasts changes; the toast widget
 * listens. Both keep the last language in their own localStorage.
 */
export function LangProvider({ owner = false, children }: { owner?: boolean; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(loadLang);

  const setLang = useCallback(
    (next: Lang) => {
      setLangState(next);
      saveLang(next);
      if (owner) void events().then(api => api?.emit(EVENT, next).catch(() => {}));
    },
    [owner],
  );

  useEffect(() => {
    let stop: Array<() => void> = [];
    let cancelled = false;
    void events().then(async api => {
      if (!api || cancelled) return;
      try {
        if (owner) {
          stop.push(await api.listen(REQUEST_EVENT, () => void api.emit(EVENT, loadLang()).catch(() => {})));
          await api.emit(EVENT, loadLang()); // for a toast widget that started first
        } else {
          stop.push(
            await api.listen<Lang>(EVENT, event => {
              if (event.payload === 'en' || event.payload === 'id') {
                setLangState(event.payload);
                saveLang(event.payload);
              }
            }),
          );
          await api.emit(REQUEST_EVENT);
        }
      } catch {
        // no event bus (preview): the stored language is used
      }
    });
    return () => {
      cancelled = true;
      stop.forEach(fn => fn());
      stop = [];
    };
  }, [owner]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo(() => ({ lang, locale: LOCALES[lang], t: translator(lang), setLang }), [lang, setLang]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang() {
  const value = useContext(LangContext);
  if (!value) throw new Error('useLang outside LangProvider');
  return value;
}
