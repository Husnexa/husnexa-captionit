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

# A new source file that was never added to git would ship in the installer but not in the repository
$untracked = git ls-files --others --exclude-standard -- src public scripts desktop | Where-Object { $_ -notmatch '-2(\.[^./]+)?$' }
if ($untracked) { throw "Add these new files to git first:`n$($untracked -join "`n")" }

# The release commit is public: it must carry the GitHub noreply address
if ((git config user.email) -notmatch '@users\.noreply\.github\.com$') { throw 'Set the GitHub noreply address in git config user.email first.' }

# master is only changed through a pull request
$branch = git rev-parse --abbrev-ref HEAD
if ($branch -in 'master', 'HEAD') { throw 'Make a branch for this release first: git switch -c release/<name>' }
git fetch -q origin master
git merge-base --is-ancestor origin/master HEAD
if ($LASTEXITCODE -ne 0) { throw 'Rebase this branch on origin/master first.' }

npm.cmd run lint
if ($LASTEXITCODE -ne 0) { throw 'Type check failed.' }
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw 'Tests failed.' }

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
$bad = git log 'origin/master..HEAD' --format='%ae%n%ce' | Where-Object { $_ -notmatch '@users\.noreply\.github\.com$' }
if ($bad) { throw 'A commit does not carry the GitHub noreply address.' }

# Publish through a pull request: push the branch, wait for CI, then move master forward to it.
git push -u origin $branch
if ($LASTEXITCODE -ne 0) { throw 'Push failed.' }
$title = git log --reverse --format=%s 'origin/master..HEAD' | Select-Object -First 1
gh pr create --base master --head $branch --title $title --body $(if ($Notes) { $Notes } else { "Husnexa Captionit $version" })
if ($LASTEXITCODE -ne 0) { throw 'Could not open the pull request.' }
$tries = 0
do { Start-Sleep -Seconds 10; $checks = gh pr checks $branch --json name --jq length; $tries++ } until ([int]$checks -gt 0 -or $tries -ge 12)
gh pr checks $branch --watch
if ($LASTEXITCODE -ne 0) { throw 'CI did not pass. Fix it on this branch and try again; nothing was merged.' }
git push origin "${branch}:master"
if ($LASTEXITCODE -ne 0) { throw 'master moved on. Rebase the branch and try again.' }
git push origin --delete $branch

if (-not $Notes) { $Notes = "Husnexa Captionit $version. Installed copies will offer an Update now button." }
gh release create "v$version" $exe "$exe.blockmap" 'dist-desktop\latest.yml' --title "Husnexa Captionit $version" --notes $Notes --target master
if ($LASTEXITCODE -ne 0) { throw 'Release failed.' }
Write-Host "Released v$version"
