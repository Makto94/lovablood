param(
    [switch]$Run,
    [string]$BloodExe = ""
)

$ErrorActionPreference = 'Stop'

$expDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$rootDir = Split-Path -Parent (Split-Path -Parent $expDir)
$stageDir = Join-Path $expDir '.stage'
$distDir = Join-Path $expDir 'dist'

if (-not $BloodExe) {
    $sideBySide = Join-Path $env:LOCALAPPDATA 'Programs\Blood-0.0.28\bin\blood.exe'
    if (Test-Path $sideBySide) {
        $BloodExe = $sideBySide
    } else {
        $BloodExe = (Get-Command blood -ErrorAction Stop).Source
    }
}

$bloodBin = Split-Path -Parent $BloodExe
$env:PATH = "$bloodBin;C:\Program Files\LLVM\bin;" + $env:PATH

Write-Host "[1/4] Staging untouched examples/tip-splitter/app.blood + vein/ + native/..."
if (Test-Path $stageDir) { Remove-Item -Recurse -Force $stageDir }
New-Item -ItemType Directory -Path (Join-Path $stageDir 'app') -Force | Out-Null
New-Item -ItemType Directory -Path $distDir -Force | Out-Null

Copy-Item -Recurse -Force (Join-Path $rootDir 'vein') (Join-Path $stageDir 'vein')
Copy-Item -Force (Join-Path $rootDir 'starter\app\package.blood') (Join-Path $stageDir 'app\package.blood')
Copy-Item -Force (Join-Path $rootDir 'examples\tip-splitter\app.blood') (Join-Path $stageDir 'app\app.blood')
Copy-Item -Force (Join-Path $rootDir 'examples\tip-splitter\app_tests.blood') (Join-Path $stageDir 'app\app_tests.blood')
Copy-Item -Recurse -Force (Join-Path $expDir 'native') (Join-Path $stageDir 'native')
$lockFile = Join-Path $expDir 'package.lock'
$hasLock = Test-Path $lockFile
if ($hasLock) {
    Copy-Item -Force $lockFile (Join-Path $stageDir 'package.lock')
}

$ws = @"
Workspace {
    members: ["vein", "app", "native"]
    toolchain: "0.0.28"
}
"@
[System.IO.File]::WriteAllText((Join-Path $stageDir 'workspace.blood'), $ws, [System.Text.UTF8Encoding]::new($false))

Push-Location $stageDir
try {
    & $BloodExe --version
    if ($hasLock) {
        Write-Host "[2/4] blood pkg fetch & check..."
        & $BloodExe pkg fetch
    } else {
        Write-Host "[2/4] blood pkg lock & check..."
        & $BloodExe pkg lock
    }
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & $BloodExe check
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[3/4] blood test --engine native..."
    & $BloodExe test --engine native
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "[4/4] Building dist\tip-splitter.exe (--release)..."
    $outExe = Join-Path $distDir 'tip-splitter.exe'
    & $BloodExe build --release native -o $outExe
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    Pop-Location
}

# Optional: switch subsystem to WINDOWS GUI if editbin is present so no console window opens behind the app.
$editbin = $null
if ($env:VCToolsInstallDir) {
    $cand = Join-Path $env:VCToolsInstallDir 'bin\Hostx64\x64\editbin.exe'
    if (Test-Path $cand) { $editbin = $cand }
}
if ($editbin) {
    & $editbin /NOLOGO /SUBSYSTEM:WINDOWS $outExe | Out-Null
}

Write-Host "PASS: built $outExe"
if ($Run) {
    Start-Process -FilePath $outExe -WorkingDirectory $distDir
}
