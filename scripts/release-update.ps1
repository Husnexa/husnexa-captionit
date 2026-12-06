# One-command update release: builds the installer, pushes the version bump and
# publishes a GitHub Release that installed apps will offer as "Update now".
# Usage (from the project folder):  powershell -ExecutionPolicy Bypass -File scripts\release-update.ps1 -Notes "What changed"
param(
  [string]$Notes = ''
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

if (-not (Get-Command gh -ErrorAction SilentlyContinue)) { throw 'GitHub CLI (gh) is not installed.' }
gh auth status *> $null
if ($LASTEXITCODE -ne 0) { throw 'Run "gh auth login" first.' }

# Everything except the version files and untracked folders must already be committed,
# so the Release matches the code that gets pushed.
$dirty = git status --porcelain --untracked-files=no | Where-Object { $_ -notmatch 'package(-lock)?\.json$' }
if ($dirty) { throw "Commit your changes first:`n$($dirty -join "`n")" }

npm.cmd run desktop:exe
if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$exe = "dist-desktop\Husnexa-Captionit-Setup-$version.exe"
foreach ($f in @($exe, "$exe.blockmap", 'dist-desktop\latest.yml')) {
  if (-not (Test-Path $f)) { throw "Missing build file: $f" }
}

git add package.json package-lock.json
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) { git commit -q -m "Release $version" }
git push origin HEAD
if ($LASTEXITCODE -ne 0) { throw 'Push failed.' }

if (-not $Notes) { $Notes = "Husnexa Captionit $version. Installed copies will offer an Update now button." }
gh release create "v$version" $exe "$exe.blockmap" 'dist-desktop\latest.yml' --title "Husnexa Captionit $version" --notes $Notes --target (git rev-parse --abbrev-ref HEAD)
if ($LASTEXITCODE -ne 0) { throw 'Release failed.' }
Write-Host "Released v$version"
