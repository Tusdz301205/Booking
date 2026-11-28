#requires -Version 7.2
$ErrorActionPreference = 'Stop'
$taskRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$taskRelease = Join-Path $taskRoot '.local/publish-20261020'
$taskApi = Join-Path $taskRelease 'api'
$taskOutput = Join-Path $taskApi 'workspace'
New-Item -ItemType Directory -Force -Path $taskOutput | Out-Null
$taskGitRoot = & git -C $taskRoot rev-parse --show-toplevel
if ($LASTEXITCODE -ne 0) { throw 'Cannot identify source checkout root' }
$taskCommit = & git -C $taskGitRoot rev-parse HEAD
if ($LASTEXITCODE -ne 0) { throw 'Cannot pin source commit' }
$taskZip = Join-Path $taskOutput 'BeautyBook-source.zip'
& git -C $taskGitRoot archive --format=zip --output $taskZip HEAD
if ($LASTEXITCODE -ne 0) { throw 'Source archive failed' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$taskArchive = [IO.Compression.ZipFile]::Open($taskZip, [IO.Compression.ZipArchiveMode]::Update)
try {
  function Add-ReleaseFile([string]$source, [string]$entryName) {
    if ($entryName.Contains('..') -or $entryName.StartsWith('/')) { throw 'Unsafe archive name' }
    $taskArchive.GetEntry($entryName)?.Delete()
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($taskArchive, $source, $entryName, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
  $taskMappings = @{ api='api'; web='web'; mobile='mobile' }
  foreach ($kind in $taskMappings.Keys) {
    $component = Join-Path $taskRelease $kind
    if ($kind -eq 'api') { Add-ReleaseFile (Join-Path $component '.env.example') 'api/.env.example' }
    else { Add-ReleaseFile (Join-Path $component '.env') ($taskMappings[$kind]+'/.env') }
    if ($kind -ne 'api') { Add-ReleaseFile (Join-Path $component 'install.ps1') ($taskMappings[$kind]+'/install.ps1') }
  }
  foreach ($relative in @('.gitignore','scripts/verify-portable.cjs','docs/CLONE_AND_RUN.md','docs/PUBLICATION_VALIDATION.json')) {
    Add-ReleaseFile (Join-Path $taskApi $relative) ('api/'+$relative)
  }
  foreach ($file in Get-ChildItem -LiteralPath (Join-Path $taskApi 'database') -File -Recurse) {
    $relative = [IO.Path]::GetRelativePath($taskApi, $file.FullName).Replace('\','/')
    Add-ReleaseFile $file.FullName ('api/'+$relative)
  }
  Add-ReleaseFile (Join-Path $taskRoot 'docs/beautybook-mvp48/CLONE_AND_RUN.md') 'api/README.quickstart.md'
} finally { $taskArchive.Dispose() }
$taskArchive = [IO.Compression.ZipFile]::OpenRead($taskZip)
try {
  foreach ($requiredProject in @('api/','web/','mobile/')) {
    if (!($taskArchive.Entries | Where-Object {$_.FullName.StartsWith($requiredProject)} | Select-Object -First 1)) { throw ('Missing project in full archive: '+$requiredProject) }
  }
  $taskFiles = @()
  foreach ($entry in @($taskArchive.Entries | Where-Object { !$_.FullName.EndsWith('/') })) {
    if ($entry.FullName.Contains('\')) { throw 'Archive entry contains Windows separators' }
    $stream = $entry.Open()
    try { $digest = [Security.Cryptography.SHA256]::HashData($stream); $taskFiles += @{path=$entry.FullName; bytes=$entry.Length; sha256=[Convert]::ToHexString($digest).ToLowerInvariant()} } finally { $stream.Dispose() }
  }
} finally { $taskArchive.Dispose() }
$taskArchive = [IO.Compression.ZipFile]::Open($taskZip, [IO.Compression.ZipArchiveMode]::Update)
try {
  $inner = $taskArchive.CreateEntry('SOURCE_ARCHIVE_MANIFEST.json')
  $writer = [IO.StreamWriter]::new($inner.Open(), [Text.UTF8Encoding]::new($false))
  try { $writer.Write((@{sourceCommit=$taskCommit; files=$taskFiles} | ConvertTo-Json -Depth 5)) } finally { $writer.Dispose() }
} finally { $taskArchive.Dispose() }
$taskManifest = @{sourceCommit=$taskCommit; archive='BeautyBook-source.zip'; bytes=(Get-Item -LiteralPath $taskZip).Length; sha256=(Get-FileHash -LiteralPath $taskZip -Algorithm SHA256).Hash.ToLowerInvariant(); files=$taskFiles.Count; includes=@('All tracked source/tests/tools/docs/design', 'API .env.example and client development templates', 'Portable SQL/media; no source secrets/private backup/node_modules'); extraction='Extract to a new directory; see README.md'}
$taskManifest | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $taskOutput 'MANIFEST.json') -Encoding utf8NoBOM
$taskManifest | ConvertTo-Json -Depth 5
