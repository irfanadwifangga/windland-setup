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
# Tool eksternal yang dipakai (semua opsional kecuali oh-my-posh):
#   winget install JanDeDobbeleer.OhMyPosh   (prompt)
#   winget install ajeetdsouza.zoxide        (cd pintar: z, zi)
#   winget install lsd-rs.lsd                (pengganti ls, ikon bawaan)
#   winget install fzf                       (fuzzy finder)
#   winget install sharkdp.fd                (pencari file cepat untuk fzf)
#   winget install sharkdp.bat               (preview file berwarna, opsional)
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
#   va               : aktifkan venv di folder ini (.venv / venv)
#   sys / topmem     : CPU+RAM saat ini / 8 proses penghabis RAM
#   du [path]        : ukuran file, atau isi folder diurutkan dari yang terbesar
# ==================================================================

# Berhenti di sini jika bukan terminal interaktif.
# (ConsoleHost = terminal biasa; IsOutputRedirected = output dialihkan ke file/pipe)
if ($Host.Name -ne 'ConsoleHost' -or [Console]::IsOutputRedirected) { return }

# ---------- Prompt ----------
# Tema: json.omp.json di folder yang sama dengan file ini (terminal/ di repo).
# Biaya init ~280 ms (terukur sebelumnya), bagian terbesar dari waktu startup.
# Render prompt sendiri hanya beberapa ms; ukur ulang setelah ganti tema.
#
# Python venv: matikan prefix "(.venv)" bawaan Activate.ps1 supaya tidak ganda
# dengan segmen python di tema (status venv sudah ditampilkan oleh tema).
$env:VIRTUAL_ENV_DISABLE_PROMPT = '1'
oh-my-posh init pwsh --config (Join-Path $PSScriptRoot 'json.omp.json') | Invoke-Expression

# ---------- PSReadLine: perilaku interaktif ----------
# Sumber prediksi: riwayat + plugin (CompletionPredictor) jika terpasang,
# kalau tidak, riwayat saja. CompletionPredictor memprediksi argumen perintah
# (nama parameter, subcommand, dst.) dari mesin Tab completion. Makin banyak
# completer terdaftar (winget, rustup, gh, ...), makin berguna prediksinya.
# Catatan: menambah waktu import dan bisa menambah jeda tipis tiap ketikan;
# hapus blok ini jika terasa mengganggu.
if (Get-Module -ListAvailable CompletionPredictor) {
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

# ---------- PSFzf: Ctrl+R, Ctrl+T, Alt+C ----------
# Prasyarat: fzf terpasang + Install-Module PSFzf. Jika tidak ada, blok ini dilewati.
# Biaya import PSFzf bervariasi (ukur sendiri). Jika terlalu mahal, hapus blok ini.
# Catatan: Alt+C mengandalkan dukungan FZF_ALT_C_COMMAND dari versi PSFzf yang
# terpasang. Uji: tekan Alt+C di folder proyek; kalau node_modules masih muncul,
# variabel itu belum dihormati oleh versi PSFzf-mu.
if ((Get-Command fzf -ErrorAction SilentlyContinue) -and (Get-Module -ListAvailable PSFzf)) {
    Import-Module PSFzf
    Set-PsFzfOption `
        -PSReadlineChordProvider 'Ctrl+t' `
        -PSReadlineChordReverseHistory 'Ctrl+r' `
        -PSReadlineChordSetLocation 'Alt+c'

    # Tab = daftar fzf yang bisa disaring sambil mengetik (menggantikan Tab bawaan).
    # Butuh DUA langkah: pasang handler tombol, lalu aktifkan -TabExpansion.
    # Uji terutama di path yang berisi spasi (mis. C:\Users\Nagatsu Akiza).
    # Jika bermasalah, hapus dua baris di bawah ini; Tab kembali ke bawaan.
    Set-PSReadLineKeyHandler -Key Tab -ScriptBlock { Invoke-FzfTabCompletion }
    Set-PsFzfOption -TabExpansion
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
# va = aktifkan venv di folder ini (cari .venv lalu venv). Tema menampilkan
# "no venv" (merah) jika di proyek Python tapi belum aktif, dan nama venv (hijau) jika aktif.
# Setelah aktivasi, konteks proyek disegarkan supaya versi Python yang tampil
# adalah versi milik venv (python di PATH berubah). Aktivasi manual lewat
# .\.venv\Scripts\activate.ps1 TIDAK memicu ini; versi diperbarui pada cd berikutnya.
# Nonaktifkan dengan: deactivate (fungsi bawaan dari Activate.ps1).
# Sengaja TIDAK ada auto-activate saat cd: perilaku tersembunyi seperti itu
# bisa mengejutkan dan sulit di-debug.
function va {
    $activate = '.venv', 'venv' |
        ForEach-Object { Join-Path $_ 'Scripts\Activate.ps1' } |
        Where-Object { Test-Path $_ } |
        Select-Object -First 1

    if ($activate) {
        . $activate
        Update-OmpProjectContext
    } else {
        Write-Host 'Tidak ada .venv/venv di folder ini. Buat dengan: python -m venv .venv' -ForegroundColor Yellow
    }
}

# ---------- Pemantau sistem (on-demand, nol biaya saat idle) ----------
# sys     = CPU + RAM saat ini. CPU memakai Win32_Processor.LoadPercentage
#           (rata-rata singkat; cukup untuk "berat atau tidak", bukan profiling).
# topmem  = 8 proses dengan pemakaian RAM terbesar.
function sys {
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
# Folder besar (node_modules, .venv) bisa makan beberapa detik.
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

# ---------- Konteks Proyek (Oh My Posh) ----------
# Oh My Posh bawaan hanya memindai file di direktori aktif saat ini, sehingga
# nama proyek & bahasa utama hilang saat masuk ke subfolder (mis. src/).
# Blok ini menelusuri folder induk hingga root proyek (.git / file manifest)
# lalu menyimpan hasilnya ke env var yang dibaca oleh tema ~/json.omp.json.
#
# Performa (terukur): ~9-12 ms per cd di proyek, ~3 ms di folder biasa.
#   - Hanya berjalan saat berpindah direktori (LocationChangedAction), bukan tiap Enter.
#   - Versi runtime/compiler di-cache di $global:_OmpVerCache dengan kunci
#     (tool | root proyek | path executable): satu proses per tool setiap kali
#     pertama masuk ke proyek baru, setelahnya hanya cek keberadaan file.
#     Cache per proyek membuat versi benar untuk toolchain yang dipasang per
#     proyek (rust-toolchain.toml, nvm/fnm, uv python pin). Catatan: pertama kali
#     di proyek .NET/Java, 'dotnet --version' / 'java -version' bisa makan ratusan ms.
$global:_OmpVerCache = @{}
$global:_OmpRoot     = ''

function Get-OmpToolVersion {
    param(
        [string]$Key,
        [string]$Exe,
        [scriptblock]$Resolver
    )
    $path = (Get-Command $Exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
    if (-not $path) { return '' }

    $cacheKey = "$Key|$global:_OmpRoot|$path"
    if (-not $global:_OmpVerCache.ContainsKey($cacheKey)) {
        try {
            $val = & $Resolver
            $global:_OmpVerCache[$cacheKey] = if ($val) { "$val".Trim() } else { '' }
        } catch {
            $global:_OmpVerCache[$cacheKey] = ''
        }
    }
    return $global:_OmpVerCache[$cacheKey]
}

function Get-OmpNodePackageVersion {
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
function Clear-OmpProjectContext {
    foreach ($n in 'OMP_PROJECT_ROOT_NAME', 'OMP_PY_VER', 'OMP_DOTNET_VER', 'OMP_RUST_VER',
                   'OMP_GO_VER', 'OMP_NODE_VER', 'OMP_JAVA_VER', 'OMP_LUA_VER',
                   'OMP_ASTRO_VER', 'OMP_VITE_VER') {
        Remove-Item "Env:$n" -ErrorAction SilentlyContinue
    }
}

function Update-OmpProjectContext {
    # Di luar FileSystem (mis. HKLM:, Cert:) tidak ada konteks proyek.
    if ((Get-Location).Provider.Name -ne 'FileSystem') { Clear-OmpProjectContext; return }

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
    Clear-OmpProjectContext

    if (-not $root) { return }
    $global:_OmpRoot = $root    # dipakai sebagai bagian kunci cache versi

    # Nama folder root proyek ditampilkan di jangkar kiri baris ke-2
    $env:OMP_PROJECT_ROOT_NAME = Split-Path $root -Leaf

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

    # Ambil versi runtime/compiler. Get-OmpToolVersion mengembalikan '' jika tool
    # tidak terpasang; hasil di-cache per (tool, root proyek, path executable).
    if ($hasPy)     { $env:OMP_PY_VER     = Get-OmpToolVersion 'py'     'python' { (python --version 2>&1) -replace 'Python\s+', '' } }
    if ($hasDotnet) { $env:OMP_DOTNET_VER = Get-OmpToolVersion 'dotnet' 'dotnet' { dotnet --version 2>$null } }
    if ($hasRust)   { $env:OMP_RUST_VER   = Get-OmpToolVersion 'rust'   'rustc'  { ((rustc --version 2>$null) -split ' ')[1] } }
    if ($hasGo)     { $env:OMP_GO_VER     = Get-OmpToolVersion 'go'     'go'     { (go version 2>$null) -replace '.*go([0-9.]+).*', '$1' } }
    if ($hasNode)   { $env:OMP_NODE_VER   = Get-OmpToolVersion 'node'   'node'   { (node --version 2>$null) -replace '^v', '' } }
    if ($hasJava)   { $env:OMP_JAVA_VER   = Get-OmpToolVersion 'java'   'java'   { ((java -version 2>&1) | Select-Object -First 1) -replace '.*version\s+"([^"]+)".*', '$1' } }
    if ($hasLua)    { $env:OMP_LUA_VER    = Get-OmpToolVersion 'lua'    'lua'    { (lua -v 2>&1) -replace 'Lua\s+([0-9.]+).*', '$1' } }

    # Ambil versi Astro & Vite langsung dari node_modules proyek (tanpa spawn proses CLI)
    if ($hasAstro) { $env:OMP_ASTRO_VER = Get-OmpNodePackageVersion -Paths $checkPaths -PackageName 'astro' -FallbackLabel 'Astro' }
    if ($hasVite)  { $env:OMP_VITE_VER  = Get-OmpNodePackageVersion -Paths $checkPaths -PackageName 'vite'  -FallbackLabel 'Vite' }
}

# Pasang hook ke LocationChangedAction tanpa menimpa handler bawaan (mis. zoxide).
# Guard mencegah hook terpasang berlapis jika profil dimuat ulang (. $PROFILE).
if (-not $global:_OmpHookInstalled) {
    $global:_OmpHookInstalled = $true
    $prevLocationAction = $ExecutionContext.InvokeCommand.LocationChangedAction
    $ExecutionContext.InvokeCommand.LocationChangedAction = {
        if ($prevLocationAction) { & $prevLocationAction @args }
        Update-OmpProjectContext
    }.GetNewClosure()
}

# Jalankan sekali saat shell pertama kali dibuka
Update-OmpProjectContext

# Pastikan ContinuationPrompt selalu kosong (mencegah sisa '[0m' atau '>' dari Oh My Posh)
$origPrompt = $function:prompt
function global:prompt {
    $out = & $origPrompt
    Set-PSReadLineOption -ContinuationPrompt ''
    return $out
}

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
