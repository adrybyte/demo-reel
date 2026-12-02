# demo-reel installer (Windows).
#
#   irm https://raw.githubusercontent.com/adrybyte/demo-reel/main/install.ps1 | iex
#
# Or download the repo, then:
#   .\install.ps1            install
#   .\install.ps1 -Update    refresh an existing install
#   .\install.ps1 -Force     reinstall over an existing copy
#   .\install.ps1 -Uninstall remove it
#
# No configuration files are touched: OpenCode discovers any folder inside
# ~/.config/opencode/skills automatically.

param(
  [string]$Version = 'v1.0.0',
  [string]$Target,
  [switch]$Update,
  [switch]$Force,
  [switch]$Uninstall
)

$ErrorActionPreference = 'Stop'
$Repo = 'adrybyte/demo-reel'
$SkillName = 'demo-reel'
$DocsUrl = 'https://github.com/adrybyte/demo-reel'

function Say([string]$text) { Write-Host "  $text" }
function Ok([string]$text) { Write-Host "  [ok] $text" -ForegroundColor Green }
function Warn([string]$text) { Write-Host "  [!!] $text" -ForegroundColor Yellow }
function Fail([string]$text) { Write-Host "  [xx] $text" -ForegroundColor Red }

function Get-SkillsRoot {
  if ($env:OPENCODE_SKILLS_DIR) { return $env:OPENCODE_SKILLS_DIR }
  return (Join-Path $HOME '.config\opencode\skills')
}

if (-not $Target) {
  $Target = Join-Path (Get-SkillsRoot) $SkillName
}
$Target = [System.IO.Path]::GetFullPath($Target)

Write-Host ''
Write-Host '  Demo Reel installer' -ForegroundColor Cyan
Say "target: $Target"
Write-Host ''

if ($Uninstall) {
  if (-not (Test-Path $Target)) {
    Warn 'not installed, nothing to remove'
    exit 0
  }
  Remove-Item -Path $Target -Recurse -Force
  Ok 'removed'
  exit 0
}

# --- requirements ---------------------------------------------------------

$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) {
  Fail 'Node.js is not installed.'
  Say 'Download the LTS version from https://nodejs.org and run this again.'
  exit 1
}

$nodeVersion = (& node -v).Trim()
$major = 0
[void][int]::TryParse(($nodeVersion.TrimStart('v') -split '\.')[0], [ref]$major)
if ($major -lt 18) {
  Fail "Node.js $nodeVersion is too old. Version 18 or newer is required."
  Say 'Download the LTS version from https://nodejs.org and run this again.'
  exit 1
}
Ok "Node.js $nodeVersion"

$npm = Get-Command npm -ErrorAction SilentlyContinue
if (-not $npm) {
  Fail 'npm was not found. Reinstall Node.js from https://nodejs.org'
  exit 1
}

if (-not (Get-Command opencode -ErrorAction SilentlyContinue)) {
  Warn 'OpenCode was not found on PATH. Install it from https://opencode.ai'
  Say 'The skill will still be installed and works with Claude Code too.'
}
Ok 'requirements met'

# --- existing install -----------------------------------------------------

if (Test-Path $Target) {
  if (-not ($Update -or $Force)) {
    Say ''
    Warn 'already installed at the target above'
    Say 'Run with -Update to refresh it, -Force to overwrite, -Uninstall to remove.'
    exit 0
  }
  $backup = "$Target.bak"
  Remove-Item -Path $backup -Recurse -Force -ErrorAction SilentlyContinue
  Move-Item -Path $Target -Destination $backup
  Say "previous copy moved to $backup"
}

# --- download ------------------------------------------------------------

$tmp = Join-Path ([System.IO.Path]::GetTempPath()) ('demo-reel-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Path $tmp | Out-Null

try {
  $zip = Join-Path $tmp 'skill.zip'
  $url = "https://codeload.github.com/$Repo/zip/refs/tags/$Version"
  Say "downloading $Version"
  try {
    Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing
  } catch {
    throw "could not download $url`nCheck your connection, or install manually: $DocsUrl"
  }

  $unzipped = Join-Path $tmp 'unzipped'
  Expand-Archive -Path $zip -DestinationPath $unzipped -Force

  $source = Get-ChildItem -Path $unzipped -Recurse -Directory -Filter $SkillName |
    Where-Object { Test-Path (Join-Path $_.FullName 'SKILL.md') } |
    Select-Object -First 1

  if (-not $source) {
    throw 'the download did not contain the skill folder'
  }

  $parent = Split-Path -Path $Target -Parent
  if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }

  Copy-Item -Path $source.FullName -Destination $Target -Recurse -Force
  Ok 'files copied'

  Say 'installing dependencies (this takes a few seconds)'
  Push-Location $Target
  try {
    & npm install --omit=dev --no-audit --no-fund --loglevel=error 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "npm install exited with $LASTEXITCODE" }
  } finally {
    Pop-Location
  }
  Ok 'dependencies installed'

  $missing = @('playwright-core', 'gifenc', 'pngjs', 'yaml') |
    Where-Object { -not (Test-Path (Join-Path $Target "node_modules\$_")) }
  if ($missing.Count -gt 0) {
    throw ('missing packages: ' + ($missing -join ', '))
  }
  Ok 'install verified'

  if ($backup -and (Test-Path $backup)) {
    Remove-Item -Path $backup -Recurse -Force -ErrorAction SilentlyContinue
  }
} catch {
  Fail $_.Exception.Message
  Remove-Item -Path $Target -Recurse -Force -ErrorAction SilentlyContinue
  if ($backup -and (Test-Path $backup)) {
    Move-Item -Path $backup -Destination $Target -ErrorAction SilentlyContinue
    Warn 'previous copy restored'
  }
  exit 1
} finally {
  Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host ''
Ok 'Demo Reel is installed.'
Write-Host ''
Say 'Next:'
Say '  1. Open a terminal in your project folder and run: opencode'
Say '  2. Paste this prompt:'
Write-Host ''
Write-Host '       Use demo-reel to record a GIF of this app and put it in the README' -ForegroundColor Cyan
Write-Host ''
Say 'Check the setup any time with:'
Say "  node `"$Target\scripts\doctor.mjs`""
Say "Docs: $DocsUrl"
Write-Host ''
