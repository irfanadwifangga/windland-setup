# ==================================================================
# Microsoft.PowerShell_profile.ps1  (v4 - interaktif, tetap ringan)
# ==================================================================
# Bagian dari windland-setup (terminal/profile.ps1). $PROFILE cuma berisi satu baris yang
# menjalankan file ini (dibuat scripts\install.ps1), jadi edit di sini lalu commit.
# Prinsip desain:
#   1. Sesi non-interaktif (script, CI, output di-redirect) tidak memuat apa pun.
#   2. Setiap blok opsional: kalau tool-nya tidak terpasang, blok dilewati
#      tanpa error (aman dipindah ke PC lain).
#   3. Tambah satu fitur -> ukur ulang waktu startup. Jangan tambah sekaligus.
#
# Ukur waktu profil (jalankan 3x, pakai angka ke-2 dan ke-3):
#   pwsh -NoProfile -Command "Measure-Command { . '$PROFILE' }"
#
# Tool eksternal yang dipakai (semua opsional):
#   winget install Starship.Starship         (prompt)
#   winget install ajeetdsouza.zoxide        (cd pintar: z, zi)
#   winget install lsd-rs.lsd                (pengganti ls, ikon bawaan)
#   winget install fzf                       (fuzzy finder)
#   winget install sharkdp.fd                (pencari file cepat untuk fzf)
#   winget install sharkdp.bat               (preview file berwarna, opsional)
#   winget install Clement.bottom            (pemantau sistem: sys)
#   winget install rsteube.Carapace          (Tab untuk argumen git, gh, bun, uv, cargo, ...)
#   Install-Module PSFzf -Scope CurrentUser  (integrasi fzf ke PSReadLine)
#   Install-Module CompletionPredictor -Scope CurrentUser  (prediksi argumen perintah)
#
# Ringkasan shortcut:
#   Panah atas/bawah : cari riwayat berdasarkan awalan yang sudah diketik
#   Tab              : daftar completion lewat fzf (ketik untuk menyaring)
#   Ctrl+Space       : menu completion bawaan PSReadLine (tanpa fzf)
#   Ctrl+R           : cari riwayat perintah (fuzzy)
#   Ctrl+T           : pilih file/folder (fuzzy), disisipkan ke baris perintah
#   Alt+C            : masuk ke subfolder (fuzzy), langsung cd
#   z <nama>         : lompat ke folder yang pernah dikunjungi
#   zi               : sama seperti z, tapi pilih lewat daftar fuzzy
#   F2               : ganti tampilan prediksi (inline <-> list)
#   Ctrl+Z           : undo di baris perintah (bawaan PSReadLine)
#   va               : nyalakan / matikan venv di folder ini (.venv / venv)
#   sys / topmem     : pemantau sistem (bottom, q = keluar) / 8 proses penghabis RAM
#   du [path]        : ukuran file, atau isi folder diurutkan dari yang terbesar
# ==================================================================

# Berhenti di sini jika bukan terminal interaktif.
# (ConsoleHost = terminal biasa; IsOutputRedirected = output dialihkan ke file/pipe)
if ($Host.Name -ne 'ConsoleHost' -or [Console]::IsOutputRedirected) { return }

# ---------- Prompt ----------
# Starship. Tema: starship.toml di folder yang sama dengan file ini (terminal/ di repo).
# Nama proyek dan versi runtime di baris tengah berasal dari blok "Konteks Proyek" di bawah.
#
# Fungsi prompt ditulis sendiri, bukan lewat `starship init powershell`: init itu menjalankan
# starship dua kali dan memuat sebuah modul, ~150 ms setiap terminal dibuka (terukur). Yang
# dibutuhkan cuma `starship prompt`.
$env:STARSHIP_CONFIG = Join-Path $PSScriptRoot 'starship.toml'
$env:STARSHIP_SHELL  = 'pwsh'
# Matikan prefix "(.venv)" bawaan Activate.ps1: status venv sudah ada di tema.
$env:VIRTUAL_ENV_DISABLE_PROMPT = '1'
$global:_Starship = (Get-Command starship -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source

# Starship memanggil git.exe di setiap prompt. Yang ada di PATH (Git\cmd\git.exe) cuma pembungkus
# yang menjalankan git.exe asli, jadi dua proses. Langsung ke yang asli, prompt di dalam repo
# turun dari ~150 ms ke ~50 ms (terukur). Hanya berlaku untuk Starship dan carapace, bukan untuk shell ini.
$global:_StarshipGit = $null
$git = (Get-Command git -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if ($git) {
    $gitRoot = Split-Path (Split-Path $git)
    $global:_StarshipGit = 'ucrt64', 'mingw64', 'clangarm64' |
        ForEach-Object { Join-Path $gitRoot "$_\bin" } |
        Where-Object { Test-Path (Join-Path $_ 'git.exe') } |
        Select-Object -First 1
}

if ($global:_Starship) {
    Set-PSReadLineOption -ContinuationPrompt ''

    function global:prompt {
        $ok   = $?                     # harus baris pertama: apakah perintah terakhir berhasil
        $code = $global:LASTEXITCODE
        $status = if ($ok) { 0 } elseif ($code) { $code } else { 1 }

        # HKLM:, Env:, Cert: dan sejenisnya tidak punya folder: pakai $HOME supaya tidak ada yang dicari di sana.
        $folder = if ($PWD.Provider.Name -eq 'FileSystem') { $PWD.ProviderPath } else { $HOME }

        $start = [Diagnostics.ProcessStartInfo]::new($global:_Starship)
        $start.UseShellExecute = $false
        $start.CreateNoWindow = $true
        $start.RedirectStandardOutput = $true
        $start.RedirectStandardError = $true
        $start.StandardOutputEncoding = [Text.Encoding]::UTF8
        foreach ($argument in 'prompt', "--status=$status", "--path=$folder", "--logical-path=$($PWD.Path)",
                              "--terminal-width=$($Host.UI.RawUI.WindowSize.Width)") {
            $start.ArgumentList.Add($argument)
        }
        if ($global:_StarshipGit) { $start.Environment['PATH'] = "$global:_StarshipGit;$env:PATH" }
        # Status venv dihitung di tiap prompt, supaya langsung berubah setelah activate / deactivate.
        if ($env:PROMPT_PY_VER) {
            $venv = if ($env:VIRTUAL_ENV) { Split-Path $env:VIRTUAL_ENV -Leaf } else { $env:CONDA_DEFAULT_ENV }
            if ($venv) { $start.Environment['PROMPT_VENV'] = $venv } else { $start.Environment['PROMPT_NO_VENV'] = 'no venv' }
        }

        $process  = [Diagnostics.Process]::Start($start)
        $problems = $process.StandardError.ReadToEndAsync()   # mis. salah ketik di starship.toml
        $text     = $process.StandardOutput.ReadToEnd()
        if ($problems.Result.Trim()) { $Host.UI.WriteErrorLine($problems.Result.Trim()) }

        # Di luar proyek, baris tengah cuma berisi garisnya: buang, jadi promptnya dua baris.
        # Starship sendiri tidak bisa menyembunyikan baris yang isinya didorong ke kanan ($fill).
        $text = $text -replace '(?:\e\[[\d;]*m)*\u2523(?:\e\[[\d;]*m| )*\n', ''
        # PSReadLine perlu tahu tinggi prompt untuk menggambar ulang (mis. setelah Ctrl+T).
        Set-PSReadLineOption -ExtraPromptLineCount ($text.Split("`n").Length - 1)
        $text
    }
}

# ---------- PSReadLine: perilaku interaktif ----------
# Sumber prediksi: riwayat + plugin (CompletionPredictor) jika terpasang,
# kalau tidak, riwayat saja. CompletionPredictor memprediksi argumen perintah
# (nama parameter, subcommand, dst.) dari mesin Tab completion. Makin banyak
# completer terdaftar (winget, rustup, gh, ...), makin berguna prediksinya.
# Catatan: menambah waktu import dan bisa menambah jeda tipis tiap ketikan;
# hapus blok ini jika terasa mengganggu.
# Test-Module: Get-Module -ListAvailable memeriksa isi modulnya juga, ~30 ms per modul.
function Test-Module([string]$Name) {
    [bool]($env:PSModulePath.Split(';') | Where-Object { $_ -and (Test-Path (Join-Path $_ $Name)) })
}
if (Test-Module CompletionPredictor) {
    Import-Module CompletionPredictor
    Set-PSReadLineOption -PredictionSource HistoryAndPlugin
} else {
    Set-PSReadLineOption -PredictionSource History
}
Set-PSReadLineOption -PredictionViewStyle InlineView   # ganti ke ListView untuk tampilan daftar (PS 7.2+); F2 = toggle
Set-PSReadLineOption -HistorySearchCursorMovesToEnd    # kursor pindah ke akhir baris setelah cari riwayat
Set-PSReadLineOption -HistoryNoDuplicates              # riwayat tanpa duplikat berurutan
Set-PSReadLineOption -MaximumHistoryCount 10000        # simpan lebih banyak riwayat
Set-PSReadLineOption -BellStyle None                   # matikan bunyi bip

# Panah atas/bawah = cari riwayat berdasarkan awalan yang sudah diketik.
# (Hapus dua baris ini jika lebih suka perilaku panah bawaan.)
Set-PSReadLineKeyHandler -Key UpArrow   -Function HistorySearchBackward
Set-PSReadLineKeyHandler -Key DownArrow -Function HistorySearchForward

# Tab ditangani oleh PSFzf (lihat blok PSFzf di bawah). Jika PSFzf tidak
# terpasang, Tab memakai perilaku bawaan PSReadLine (siklus satu per satu).
# Ctrl+Space = menu completion bawaan PSReadLine (alternatif tanpa fzf).

# ---------- zoxide: cd pintar (z, zi) ----------
# Biaya init ~40 ms (terukur). 'zi' butuh fzf.
if (Get-Command zoxide -ErrorAction SilentlyContinue) {
    zoxide init powershell | Out-String | Invoke-Expression
}

# ---------- fzf: sumber daftar (fd) ----------
# fd mengabaikan .gitignore dan hasilnya cepat, sehingga daftar Ctrl+T / Alt+C
# tidak dipenuhi file sampah. Variabel ini HARUS diset sebelum PSFzf dipakai.
# Catatan:
#   - node_modules dan target (Rust) dikecualikan secara global. Kalau suatu
#     saat perlu menyisir isinya, cd manual saja.
#   - Di luar repo git, .gitignore tidak berlaku; pengecualian di bawah tetap jalan.
if (Get-Command fd -ErrorAction SilentlyContinue) {
    $fdExclude = '--exclude .git --exclude node_modules --exclude target'
    $env:FZF_DEFAULT_COMMAND = "fd --hidden $fdExclude"                # daftar umum
    $env:FZF_CTRL_T_COMMAND  = $env:FZF_DEFAULT_COMMAND                # Ctrl+T: file + folder
    $env:FZF_ALT_C_COMMAND   = "fd --type d --hidden $fdExclude"       # Alt+C : hanya folder
}

# Tampilan fzf (opsional, hapus tanda # untuk mengaktifkan):
# $env:FZF_DEFAULT_OPTS = '--height 40% --layout=reverse --border'

# Preview di Ctrl+T (aktif jika bat terpasang): file -> bat, folder -> lsd --tree.
# bat tidak bisa mem-preview folder, jadi perintah dibuat bercabang dengan "||" (cmd):
# jika bat gagal (mis. karena target adalah folder), jalankan lsd sebagai cadangan.
# "2>nul" menyembunyikan pesan error bat. Di Windows preview dijalankan lewat cmd,
# jadi pakai tanda kutip GANDA di dalam string.
# Jika preview folder tetap error, hapus bagian "|| lsd ..." (Ctrl+T lalu menampilkan
# error bat saat kursor di folder) atau batasi Ctrl+T ke file: fd --type f --hidden $fdExclude
if (Get-Command bat -ErrorAction SilentlyContinue) {
    $previewFallback = if (Get-Command lsd -ErrorAction SilentlyContinue) { ' || lsd --tree --depth 2 --color always {}' } else { '' }
    $env:FZF_CTRL_T_OPTS = '--preview "bat --color=always --style=numbers --line-range=:200 {} 2>nul' + $previewFallback + '"'
}

# ---------- PSFzf: Tab, Ctrl+R, Ctrl+T, Alt+C ----------
# Prasyarat: fzf terpasang + Install-Module PSFzf. Jika tidak ada, blok ini dilewati.
# Import-nya ratusan ms, jadi baru dijalankan saat salah satu tombolnya pertama kali ditekan:
# shell lebih cepat terbuka, dan hanya tekanan pertama itu yang terasa sedikit tertunda.
# Catatan: Alt+C mengandalkan dukungan FZF_ALT_C_COMMAND dari versi PSFzf yang
# terpasang. Uji: tekan Alt+C di folder proyek; kalau node_modules masih muncul,
# variabel itu belum dihormati oleh versi PSFzf-mu.
if ((Get-Command fzf -ErrorAction SilentlyContinue) -and (Test-Module PSFzf)) {
    function Import-PSFzf {
        if (Get-Module PSFzf) { return }
        Import-Module PSFzf -Global
        Set-PsFzfOption `
            -PSReadlineChordProvider 'Ctrl+t' `
            -PSReadlineChordReverseHistory 'Ctrl+r' `
            -PSReadlineChordSetLocation 'Alt+c' `
            -TabExpansion
    }
    Set-PSReadLineKeyHandler -Chord 'Ctrl+t' -ScriptBlock { Import-PSFzf; Invoke-FzfPsReadlineHandlerProvider }
    Set-PSReadLineKeyHandler -Chord 'Ctrl+r' -ScriptBlock { Import-PSFzf; Invoke-FzfPsReadlineHandlerHistory }
    Set-PSReadLineKeyHandler -Chord 'Alt+c' -ScriptBlock { Import-PSFzf; Invoke-FzfPsReadlineHandlerSetLocation }

    # Tab = daftar fzf yang bisa disaring sambil mengetik (menggantikan Tab bawaan).
    # Argumen program luar (git, gh, bun, uv, ...) ditanyakan dulu ke carapace, lihat carapace.ps1; file itu
    # baru dimuat saat Tab pertama. Sisanya (file, cmdlet, windland) tetap dari PowerShell lewat PSFzf.
    # Uji terutama di path yang berisi spasi (mis. C:\Users\Nagatsu Akiza).
    # Jika bermasalah, hapus blok di bawah ini; Tab kembali ke bawaan.
    Set-PSReadLineKeyHandler -Key Tab -ScriptBlock {
        if (-not (Test-Path Function:\Invoke-CarapaceTab)) { . (Join-Path $PSScriptRoot 'carapace.ps1') }
        if (Invoke-CarapaceTab) { return }
        Import-PSFzf
        Invoke-FzfTabCompletion
    }
}

# ---------- Listing: lsd ----------
# Alias bawaan 'ls' (Get-ChildItem) mengalahkan function, jadi dihapus dulu.
# Verifikasi: Get-Command ls  -> CommandType harus 'Function'.
# Akibat: 'ls' tidak lagi menghasilkan objek PowerShell. Untuk di-pipe ke
# cmdlet lain, pakai Get-ChildItem secara eksplisit.
if (Get-Command lsd -ErrorAction SilentlyContinue) {
    Remove-Item Alias:ls -Force -ErrorAction SilentlyContinue
    function ls { lsd @args }            # daftar biasa
    function ll { lsd -l @args }         # format panjang
    function la { lsd -a @args }         # termasuk file tersembunyi
    function lt { lsd --tree @args }     # tampilan pohon
}

# ---------- Helper kecil ----------
function .. { Set-Location .. }                       # naik satu folder

function mkcd {                                       # buat folder lalu masuk
    param([string]$Path)
    New-Item -ItemType Directory -Path $Path -Force | Out-Null
    Set-Location $Path
}

function free {                                       # ringkasan RAM, mirip 'free' di Linux
    $os    = Get-CimInstance Win32_OperatingSystem
    $total = [Math]::Round($os.TotalVisibleMemorySize / 1MB, 2)   # KB -> GB
    $free  = [Math]::Round($os.FreePhysicalMemory / 1MB, 2)
    $used  = [Math]::Round($total - $free, 2)

    [PSCustomObject]@{
        "Total (GB)" = $total
        "Used (GB)"  = $used
        "Free (GB)"  = $free
    }
}

# ---------- Python venv ----------
# va = nyalakan / matikan venv (cari .venv lalu venv di folder ini):
#   belum ada yang aktif        -> aktifkan venv folder ini
#   sudah aktif                 -> matikan (bisa juga dari subfolder)
#   yang aktif venv proyek lain -> pindah ke venv folder ini
# Tema menampilkan "no venv" (merah) jika di proyek Python tapi belum aktif, dan nama venv
# (hijau) jika aktif. Konteks proyek ikut disegarkan supaya versi Python yang tampil benar
# (python di PATH berubah). Activate.ps1 / deactivate yang dipanggil sendiri TIDAK memicu
# ini; versi diperbarui pada cd berikutnya.
# Sengaja TIDAK ada auto-activate saat cd: perilaku tersembunyi seperti itu
# bisa mengejutkan dan sulit di-debug.
function va {
    $activate = '.venv', 'venv' |
        ForEach-Object { Join-Path $_ 'Scripts\Activate.ps1' } |
        Where-Object { Test-Path $_ } |
        Select-Object -First 1
    # Fungsi deactivate dibuat oleh Activate.ps1 dan menghapus dirinya sendiri saat dipanggil,
    # jadi selama fungsi itu ada, ada venv yang aktif di terminal ini.
    $isOn = Test-Path Function:\deactivate

    if (-not $activate -and -not $isOn) {
        Write-Host 'Tidak ada .venv/venv di folder ini. Buat dengan: python -m venv .venv' -ForegroundColor Yellow
        return
    }

    $isThisOne = $isOn -and $activate -and
        $env:VIRTUAL_ENV -eq (Convert-Path -LiteralPath (Split-Path (Split-Path $activate)))
    # Yang aktif selalu dimatikan dulu, juga saat pindah: venv buatan uv dan buatan python menyimpan
    # PATH lama di tempat berbeda, jadi tanpa ini folder venv lama tertinggal di PATH.
    if ($isOn) { deactivate }
    if ($activate -and -not $isThisOne) { . $activate }
    Update-PromptContext
}

# ---------- Pemantau sistem (on-demand, nol biaya saat idle) ----------
# sys     = pemantau langsung (bottom): CPU, RAM, disk, jaringan, proses. q = keluar.
#           Tanpa bottom: CPU + RAM saat ini. CPU memakai Win32_Processor.LoadPercentage
#           (rata-rata singkat; cukup untuk "berat atau tidak", bukan profiling).
# topmem  = 8 proses dengan pemakaian RAM terbesar.
function sys {
    if (Get-Command btm -CommandType Application -ErrorAction SilentlyContinue) { btm @args; return }

    $cpu = [Math]::Round((Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average, 0)
    $os  = Get-CimInstance Win32_OperatingSystem
    $tot = $os.TotalVisibleMemorySize / 1MB                       # KB -> GB
    $use = $tot - ($os.FreePhysicalMemory / 1MB)

    [PSCustomObject]@{
        'CPU (%)'  = $cpu
        'RAM (GB)' = '{0:N1} / {1:N1}' -f $use, $tot
        'RAM (%)'  = [Math]::Round($use / $tot * 100, 0)
    }
}

function topmem {
    Get-Process |
        Sort-Object WorkingSet64 -Descending |
        Select-Object -First 8 Name, @{ n = 'MB'; e = { [Math]::Round($_.WorkingSet64 / 1MB) } }
}

# ---------- Ukuran file / folder ----------
# du                 : isi folder ini, diurutkan dari yang terbesar, + total
# du D:\Project      : sama, untuk folder lain
# du file.zip        : ukuran satu file
# du -Top 10         : hanya 10 item terbesar
# Ukuran folder dihitung rekursif. Symlink/junction folder tidak ditelusuri
# (tidak dihitung ganda), folder tanpa izin akses dilewati tanpa error.
# Folder besar (node_modules, .venv) bisa makan beberapa detik. Sudah diadu dengan dust (Rust)
# di Windows, D:\Project: fungsi ini 6 detik, dust 14 detik.
function Format-Size([long]$Bytes) {
    $units = 'B', 'KB', 'MB', 'GB', 'TB'
    $i = 0; $n = [double]$Bytes
    while ($n -ge 1024 -and $i -lt $units.Count - 1) { $n /= 1024; $i++ }
    if ($i -eq 0) { "$Bytes B" } else { '{0:N1} {1}' -f $n, $units[$i] }
}

function Get-DirSize([string]$Dir) {
    $sum = 0L; $count = 0
    $opt = [IO.EnumerationOptions]::new()
    $opt.IgnoreInaccessible = $true
    $opt.AttributesToSkip = 0              # file tersembunyi/sistem ikut dihitung
    $stack = [Collections.Generic.Stack[string]]::new()
    $stack.Push($Dir)
    while ($stack.Count -gt 0) {
        try {
            foreach ($e in [IO.DirectoryInfo]::new($stack.Pop()).EnumerateFileSystemInfos('*', $opt)) {
                if ($e -is [IO.DirectoryInfo]) {
                    if (-not ($e.Attributes -band [IO.FileAttributes]::ReparsePoint)) { $stack.Push($e.FullName) }
                } else {
                    $sum += $e.Length; $count++
                }
            }
        } catch {}
    }
    [PSCustomObject]@{ Bytes = $sum; Files = $count }
}

function du {
    param([string]$Path = '.', [int]$Top = 0)

    $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
    if (-not $item) { Write-Host "Tidak ditemukan: $Path" -ForegroundColor Yellow; return }

    if (-not $item.PSIsContainer) {
        Write-Host ('{0}  {1}' -f (Format-Size $item.Length), $item.Name) -ForegroundColor Cyan
        return
    }

    $rows = foreach ($c in Get-ChildItem -LiteralPath $item.FullName -Force -ErrorAction SilentlyContinue) {
        if ($c.PSIsContainer) {
            if ($c.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }   # junction/symlink
            $s = Get-DirSize $c.FullName
            [PSCustomObject]@{ Bytes = $s.Bytes; Files = $s.Files; Nama = "$($c.Name)\" }
        } else {
            [PSCustomObject]@{ Bytes = $c.Length; Files = 1; Nama = $c.Name }
        }
    }
    if (-not $rows) { Write-Host 'Folder kosong.' -ForegroundColor Yellow; return }

    $total = ($rows | Measure-Object Bytes -Sum).Sum
    $files = ($rows | Measure-Object Files -Sum).Sum
    $shown = $rows | Sort-Object Bytes -Descending
    if ($Top -gt 0) { $shown = $shown | Select-Object -First $Top }

    $shown | Format-Table -AutoSize @(
        @{ Label = 'Ukuran'; Expression = { Format-Size $_.Bytes }; Align = 'Right' }
        @{ Label = 'File'; Expression = { $_.Files }; Align = 'Right' }
        @{ Label = 'Nama'; Expression = { $_.Nama } }
    )
    Write-Host ('Total {0} dalam {1} file  ({2})' -f (Format-Size $total), $files, $item.FullName) -ForegroundColor Cyan
}

# ---------- Konteks Proyek (prompt) ----------
# Modul bahasa bawaan Starship hanya memindai folder aktif, sehingga nama proyek &
# bahasa utama hilang saat masuk ke subfolder (mis. src/), dan menjalankan node, rustc,
# atau python lagi di setiap prompt.
# Blok ini menelusuri folder induk hingga root proyek (.git / file manifest)
# lalu menyimpan hasilnya ke env var PROMPT_* yang dibaca oleh tema starship.toml.
#
# Performa (terukur): ~9-12 ms per cd di proyek, ~3 ms di folder biasa.
#   - Hanya berjalan saat berpindah direktori (LocationChangedAction), bukan tiap Enter.
#   - Versi runtime/compiler di-cache di $global:_PromptVerCache dengan kunci
#     (tool | root proyek | path executable): satu proses per tool setiap kali
#     pertama masuk ke proyek baru, setelahnya hanya cek keberadaan file.
#     Cache per proyek membuat versi benar untuk toolchain yang dipasang per
#     proyek (rust-toolchain.toml, nvm/fnm, uv python pin). Catatan: pertama kali
#     di proyek .NET/Java, 'dotnet --version' / 'java -version' bisa makan ratusan ms.
$global:_PromptVerCache = @{}
$global:_PromptRoot     = ''

function Get-PromptToolVersion {
    param(
        [string]$Key,
        [string]$Exe,
        [scriptblock]$Resolver
    )
    $path = (Get-Command $Exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    if (-not $path) { return '' }

    $cacheKey = "$Key|$global:_PromptRoot|$path"
    if (-not $global:_PromptVerCache.ContainsKey($cacheKey)) {
        try {
            $val = & $Resolver
            $global:_PromptVerCache[$cacheKey] = if ($val) { "$val".Trim() } else { '' }
        } catch {
            $global:_PromptVerCache[$cacheKey] = ''
        }
    }
    return $global:_PromptVerCache[$cacheKey]
}

function Get-PromptNodePackageVersion {
    param(
        [string[]]$Paths,
        [string]$PackageName,
        [string]$FallbackLabel
    )
    foreach ($p in $Paths) {
        $pkgJson = Join-Path $p "node_modules\$PackageName\package.json"
        if (Test-Path $pkgJson) {
            try {
                $ver = (Get-Content $pkgJson -Raw | ConvertFrom-Json).version
                if ($ver) { return $ver }
            } catch {}
        }
    }
    return $FallbackLabel
}

# Hapus seluruh state konteks (saat di luar proyek, baris ke-2 tema otomatis tersembunyi).
function Clear-PromptContext {
    foreach ($n in 'PROMPT_ROOT_NAME', 'PROMPT_PY_VER', 'PROMPT_DOTNET_VER', 'PROMPT_RUST_VER',
                   'PROMPT_GO_VER', 'PROMPT_NODE_VER', 'PROMPT_JAVA_VER', 'PROMPT_LUA_VER',
                   'PROMPT_ASTRO_VER', 'PROMPT_VITE_VER') {
        Remove-Item "Env:$n" -ErrorAction SilentlyContinue
    }
}

function Update-PromptContext {
    # Di luar FileSystem (mis. HKLM:, Cert:) tidak ada konteks proyek.
    if ((Get-Location).Provider.Name -ne 'FileSystem') { Clear-PromptContext; return }

    $current = (Get-Location).Path
    $dir     = $current
    $root    = $null

    # Penanda root proyek (file manifest atau folder environment)
    $markers = @(
        'pyproject.toml', 'requirements.txt', 'uv.lock', 'poetry.lock', '.venv', 'venv',
        'Cargo.toml', 'go.mod', 'package.json', 'tsconfig.json',
        'pom.xml', 'build.gradle', 'build.gradle.kts'
    )

    # Telusuri ke atas sampai menemukan .git (berhenti) atau manifest terluar
    while ($dir -and ($dir -ne $HOME) -and ($dir -ne [System.IO.Path]::GetPathRoot($dir))) {
        if (Test-Path (Join-Path $dir '.git')) {
            $root = $dir
            break
        }

        $hasManifest = $false
        foreach ($m in $markers) {
            if (Test-Path (Join-Path $dir $m)) {
                $hasManifest = $true
                break
            }
        }
        if (-not $hasManifest) {
            $hasManifest = [bool](Get-ChildItem -Path (Join-Path $dir '*') -Include '*.csproj', '*.sln', '*.py', '*.rs', '*.go', '*.lua', '*.astro', 'astro.config.*', 'vite.config.*' -ErrorAction SilentlyContinue | Select-Object -First 1)
        }
        if ($hasManifest) {
            $root = $dir
        }

        $dir = Split-Path $dir -Parent
    }

    # Reset seluruh state sebelum mengisi ulang
    Clear-PromptContext

    if (-not $root) { return }
    $global:_PromptRoot = $root    # dipakai sebagai bagian kunci cache versi

    # Nama folder root proyek ditampilkan di jangkar kiri baris ke-2
    $env:PROMPT_ROOT_NAME = Split-Path $root -Leaf

    # Pindai root proyek + folder aktif saat ini (mendukung struktur monorepo)
    $checkPaths = if ($current -ne $root) { @($root, $current) } else { @($root) }

    $hasPy   = $false; $hasDotnet = $false; $hasRust = $false
    $hasGo   = $false; $hasNode   = $false; $hasJava = $false; $hasLua = $false
    $hasAstro = $false; $hasVite  = $false

    foreach ($p in $checkPaths) {
        $glob = Join-Path $p '*'
        if ((Test-Path "$p\pyproject.toml") -or (Test-Path "$p\requirements.txt") -or (Test-Path "$p\uv.lock") -or (Test-Path "$p\poetry.lock") -or (Test-Path "$p\.venv") -or (Test-Path "$p\venv") -or (Get-ChildItem -Path $p -Filter '*.py' -ErrorAction SilentlyContinue | Select-Object -First 1)) {
            $hasPy = $true
        }
        if (Get-ChildItem -Path $glob -Include '*.csproj', '*.sln', '*.cs' -ErrorAction SilentlyContinue | Select-Object -First 1) {
            $hasDotnet = $true
        }
        if ((Test-Path "$p\Cargo.toml") -or (Get-ChildItem -Path $p -Filter '*.rs' -ErrorAction SilentlyContinue | Select-Object -First 1)) {
            $hasRust = $true
        }
        if ((Test-Path "$p\go.mod") -or (Get-ChildItem -Path $p -Filter '*.go' -ErrorAction SilentlyContinue | Select-Object -First 1)) {
            $hasGo = $true
        }
        if ((Test-Path "$p\package.json") -or (Test-Path "$p\tsconfig.json") -or (Get-ChildItem -Path $glob -Include '*.ts', '*.tsx', '*.js', '*.jsx' -ErrorAction SilentlyContinue | Select-Object -First 1)) {
            $hasNode = $true
        }
        if ((Test-Path "$p\pom.xml") -or (Test-Path "$p\build.gradle") -or (Test-Path "$p\build.gradle.kts") -or (Get-ChildItem -Path $p -Filter '*.java' -ErrorAction SilentlyContinue | Select-Object -First 1)) {
            $hasJava = $true
        }
        if (Get-ChildItem -Path $p -Filter '*.lua' -ErrorAction SilentlyContinue | Select-Object -First 1) {
            $hasLua = $true
        }
        if (Get-ChildItem -Path $glob -Include 'astro.config.*', '*.astro' -ErrorAction SilentlyContinue | Select-Object -First 1) {
            $hasAstro = $true
        }
        if (Get-ChildItem -Path $glob -Include 'vite.config.*' -ErrorAction SilentlyContinue | Select-Object -First 1) {
            $hasVite = $true
        }
    }

    # Ambil versi runtime/compiler. Get-PromptToolVersion mengembalikan '' jika tool
    # tidak terpasang; hasil di-cache per (tool, root proyek, path executable).
    if ($hasPy)     { $env:PROMPT_PY_VER     = Get-PromptToolVersion 'py'     'python' { (python --version 2>&1) -replace 'Python\s+', '' } }
    if ($hasDotnet) { $env:PROMPT_DOTNET_VER = Get-PromptToolVersion 'dotnet' 'dotnet' { dotnet --version 2>$null } }
    if ($hasRust)   { $env:PROMPT_RUST_VER   = Get-PromptToolVersion 'rust'   'rustc'  { ((rustc --version 2>$null) -split ' ')[1] } }
    if ($hasGo)     { $env:PROMPT_GO_VER     = Get-PromptToolVersion 'go'     'go'     { (go version 2>$null) -replace '.*go([0-9.]+).*', '$1' } }
    if ($hasNode)   { $env:PROMPT_NODE_VER   = Get-PromptToolVersion 'node'   'node'   { (node --version 2>$null) -replace '^v', '' } }
    if ($hasJava)   { $env:PROMPT_JAVA_VER   = Get-PromptToolVersion 'java'   'java'   { ((java -version 2>&1) | Select-Object -First 1) -replace '.*version\s+"([^"]+)".*', '$1' } }
    if ($hasLua)    { $env:PROMPT_LUA_VER    = Get-PromptToolVersion 'lua'    'lua'    { (lua -v 2>&1) -replace 'Lua\s+([0-9.]+).*', '$1' } }

    # Ambil versi Astro & Vite langsung dari node_modules proyek (tanpa spawn proses CLI)
    if ($hasAstro) { $env:PROMPT_ASTRO_VER = Get-PromptNodePackageVersion -Paths $checkPaths -PackageName 'astro' -FallbackLabel 'Astro' }
    if ($hasVite)  { $env:PROMPT_VITE_VER  = Get-PromptNodePackageVersion -Paths $checkPaths -PackageName 'vite'  -FallbackLabel 'Vite' }
}

# Pasang hook ke LocationChangedAction tanpa menimpa handler bawaan (mis. zoxide).
# Guard mencegah hook terpasang berlapis jika profil dimuat ulang (. $PROFILE).
if (-not $global:_PromptHookInstalled) {
    $global:_PromptHookInstalled = $true
    $prevLocationAction = $ExecutionContext.InvokeCommand.LocationChangedAction
    $ExecutionContext.InvokeCommand.LocationChangedAction = {
        if ($prevLocationAction) { & $prevLocationAction @args }
        Update-PromptContext
    }.GetNewClosure()
}

# Jalankan sekali saat shell pertama kali dibuka
Update-PromptContext

# Paste bersih tanpa \r\n (CRLF) & trailing newline agar tidak menyisakan baris kosong
Set-PSReadLineKeyHandler -Chord 'Ctrl+v' -ScriptBlock {
    $text = Get-Clipboard -Raw
    if ($text) {
        $clean = ($text -replace '\r\n', "`n") -replace '\n+$', ''
        [Microsoft.PowerShell.PSConsoleReadLine]::Insert($clean)
    }
}

# ---------- Windland ----------
# Toast saat command lama (>= 15 detik) selesai sementara jendela lain yang aktif,
# dan Tab completion untuk `windland`. Lihat windland.ps1.
. (Join-Path $PSScriptRoot 'windland.ps1')
