# ═══════════════════════════════════════════════════════
#  Start All Services (Mode Lokal - tanpa Docker)
#  Menjalankan semua 4 service secara paralel
# ═══════════════════════════════════════════════════════

Write-Host ""
Write-Host "╔═══════════════════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "║  🏫 Sistem Integrasi Akademik Kampus              ║" -ForegroundColor Cyan
Write-Host "║  Mode: LOCAL (tanpa Docker/MySQL/PostgreSQL)      ║" -ForegroundColor Cyan
Write-Host "╚═══════════════════════════════════════════════════╝" -ForegroundColor Cyan
Write-Host ""

# Refresh PATH for Node.js
$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path","User")

# Verifikasi Node.js
try {
    $nodeVersion = & node --version 2>&1
    Write-Host "[OK] Node.js $nodeVersion" -ForegroundColor Green
} catch {
    Write-Host "[ERROR] Node.js belum terinstall!" -ForegroundColor Red
    exit 1
}

# Install dependencies untuk semua service
$services = @("backend", "keuangan", "perpustakaan", "integration")

foreach ($svc in $services) {
    $svcPath = Join-Path $PSScriptRoot $svc
    if (-not (Test-Path (Join-Path $svcPath "node_modules"))) {
        Write-Host "[INSTALL] npm install di $svc..." -ForegroundColor Yellow
        Push-Location $svcPath
        & "C:\Program Files\nodejs\npm.cmd" install 2>&1 | Out-Null
        Pop-Location
        Write-Host "[OK] $svc dependencies installed" -ForegroundColor Green
    } else {
        Write-Host "[OK] $svc dependencies sudah ada" -ForegroundColor Green
    }
}

Write-Host ""
Write-Host "═══════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host "  Menjalankan semua service..." -ForegroundColor Cyan
Write-Host "═══════════════════════════════════════════════════" -ForegroundColor Cyan
Write-Host ""

# Set environment variables
$env:LOCAL_MODE = "true"
$env:PORT = ""

# Start Keuangan (port 5000)
$keuangan = Start-Process -FilePath "node" -ArgumentList "app.js" -WorkingDirectory (Join-Path $PSScriptRoot "keuangan") -PassThru -NoNewWindow -RedirectStandardOutput "NUL" -RedirectStandardError "NUL"
Write-Host "[START] Keuangan Service  → http://localhost:5000" -ForegroundColor Magenta

# Start Perpustakaan (port 6000)
$env:LOCAL_MODE = "true"
$perpustakaan = Start-Process -FilePath "node" -ArgumentList "app.js" -WorkingDirectory (Join-Path $PSScriptRoot "perpustakaan") -PassThru -NoNewWindow -Environment @{LOCAL_MODE="true"} -RedirectStandardOutput "NUL" -RedirectStandardError "NUL" -ErrorAction SilentlyContinue
Write-Host "[START] Perpustakaan Service → http://localhost:6000" -ForegroundColor Magenta

# Start Integration (port 7000)
$integration = Start-Process -FilePath "node" -ArgumentList "app.js" -WorkingDirectory (Join-Path $PSScriptRoot "integration") -PassThru -NoNewWindow -RedirectStandardOutput "NUL" -RedirectStandardError "NUL" -ErrorAction SilentlyContinue
Write-Host "[START] Integration Service → http://localhost:7000" -ForegroundColor Magenta

# Wait a moment for other services to be ready
Start-Sleep -Seconds 2

# Start Backend (port 4000)
$backend = Start-Process -FilePath "node" -ArgumentList "app.js" -WorkingDirectory (Join-Path $PSScriptRoot "backend") -PassThru -NoNewWindow -RedirectStandardOutput "NUL" -RedirectStandardError "NUL" -ErrorAction SilentlyContinue
Write-Host "[START] Backend/SIAKAD    → http://localhost:4000" -ForegroundColor Magenta

Write-Host ""
Write-Host "═══════════════════════════════════════════════════" -ForegroundColor Green
Write-Host "  ✅ Semua service berjalan!" -ForegroundColor Green
Write-Host "═══════════════════════════════════════════════════" -ForegroundColor Green
Write-Host ""
Write-Host "  📝 Client:         buka client/index.html di browser" -ForegroundColor White
Write-Host "  📝 GraphQL:        http://localhost:4000/graphql" -ForegroundColor White
Write-Host "  📝 Keuangan API:   http://localhost:5000/api/tagihan" -ForegroundColor White
Write-Host "  📝 Perpustakaan:   http://localhost:6000/api/anggota" -ForegroundColor White
Write-Host "  📝 Integration:    http://localhost:7000/status" -ForegroundColor White
Write-Host ""
Write-Host "  Tekan Ctrl+C untuk menghentikan semua service" -ForegroundColor Yellow
Write-Host ""

# Wait and cleanup on exit
try {
    Wait-Process -Id $backend.Id
} finally {
    Write-Host "Menghentikan semua service..." -ForegroundColor Yellow
    $keuangan, $perpustakaan, $integration, $backend | ForEach-Object {
        if ($_ -and !$_.HasExited) { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
    }
    Write-Host "Semua service dihentikan." -ForegroundColor Green
}
