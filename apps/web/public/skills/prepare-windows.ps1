# Plugway Windows x64. Run from the project root after checking this script's SHA-256.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][uri]$Url,
    [Parameter(Mandatory)][ValidatePattern('^[a-fA-F0-9]{64}$')][string]$Sha256,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_-]{1,100}$')][string]$SkillFolder,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_-]{1,100}$')][string]$Revision,
    [Parameter(Mandatory)][ValidatePattern('^[a-zA-Z0-9_-]{1,100}$')][string]$Variant
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$hash = $Sha256.ToLowerInvariant()
if ($Url.Scheme -ne 'https' -and !($Url.Scheme -eq 'http' -and $Url.IsLoopback)) {
    throw 'Use the HTTPS download URL returned by Plugway.'
}

function Assert-PlainItem([string]$Path) {
    $item = Get-Item -LiteralPath $Path -Force
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected link: $Path" }
}

function Get-ChildDirectory([string]$Parent, [string]$Name) {
    $path = Join-Path $Parent $Name
    if (Test-Path -LiteralPath $path) { Assert-PlainItem $path }
    return [IO.Directory]::CreateDirectory($path).FullName
}

function Assert-EntryPath([string]$Name) {
    if ($Name -match '[\\:\x00-\x1f<>|"?*]') { throw 'Invalid archive entry.' }
    foreach ($p in $Name.Split('/')) {
        if (!$p -or $p -in '.', '..' -or $p -match '[ .]$|^(con|nul|aux|prn|com[1-9]|lpt[1-9])(\.|$)') {
            throw "Invalid archive path: $Name"
        }
    }
}

function Get-ContentHash([IO.Stream]$Stream) {
    $algorithm = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($algorithm.ComputeHash($Stream))).Replace('-', '').ToLowerInvariant() }
    finally { $algorithm.Dispose() }
}

function Test-Copy([string]$Path, $Files) {
    if (![IO.Directory]::Exists($Path)) { return $false }
    $count = 0
    $pending = [Collections.Generic.Stack[string]]::new()
    $pending.Push($Path)
    while ($pending.Count) {
        $dir = $pending.Pop()
        Assert-PlainItem $dir
        foreach ($item in Get-ChildItem -LiteralPath $dir -Force) {
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { return $false }
            if ($item.PSIsContainer) { $pending.Push($item.FullName); continue }
            $key = $item.FullName.Substring($Path.Length + 1).Replace('\','/')
            $expected = $Files[$key]
            if (!$expected -or $item.Length -ne $expected.size) { return $false }
            if ((Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash -ne $expected.sha256) { return $false }
            $count++
        }
    }
    return $count -eq $Files.Count
}

$workspace = (Get-Location -PSProvider FileSystem).ProviderPath
$managed = Get-ChildDirectory $workspace '.plugway'
$archives = Get-ChildDirectory $managed 'archives'
$skills = Get-ChildDirectory $managed 'skills'
$package = Get-ChildDirectory $skills $SkillFolder
$revisionDir = Get-ChildDirectory $package $Revision
$variantDir = Get-ChildDirectory $revisionDir $Variant
$zipPath = Join-Path $archives "$hash.zip"
if (Test-Path -LiteralPath $zipPath) { Assert-PlainItem $zipPath }
if (!(Test-Path -LiteralPath $zipPath) -or (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash -ne $hash) {
    $download = Join-Path $archives ([guid]::NewGuid().ToString() + '.partial')
    try {
        Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $download -MaximumRedirection 0
        if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $hash) { throw 'Archive integrity check failed.' }
        # Keep a modified pre-existing archive untouched.
        if ([IO.File]::Exists($zipPath) -and (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash -ne $hash) {
            [IO.File]::Move($zipPath, (Join-Path $archives ([guid]::NewGuid().ToString() + '.changed')))
        }
        try { [IO.File]::Move($download, $zipPath) }
        catch [IO.IOException] { if (![IO.File]::Exists($zipPath)) { throw } }
    } finally { if ([IO.File]::Exists($download)) { [IO.File]::Delete($download) } }
}

$stream = [IO.File]::OpenRead($zipPath)
$archive = $null
try {
    if ((Get-ContentHash $stream) -ne $hash) { throw 'Archive changed.' }
    $stream.Position = 0
    $archive = [IO.Compression.ZipArchive]::new($stream, [IO.Compression.ZipArchiveMode]::Read)
    $manifest = $archive.GetEntry('.plugway-manifest.json')
    if (!$manifest -or $manifest.Length -gt 33554432) { throw 'Invalid Plugway manifest.' }
    $reader = [IO.StreamReader]::new($manifest.Open())
    try { $metadata = $reader.ReadToEnd() | ConvertFrom-Json } finally { $reader.Dispose() }
    $files = @{}
    foreach ($file in $metadata.files) {
        Assert-EntryPath $file.path
        if ($file.sha256 -notmatch '^[a-f0-9]{64}$' -or $file.size -lt 0) { throw 'Invalid file metadata.' }
        $files.Add($file.path, $file)
    }
    if (!$files.Count) { throw 'Empty distribution.' }
    $manifestStream = $manifest.Open()
    try { $files.Add($manifest.FullName, @{size=$manifest.Length; sha256=(Get-ContentHash $manifestStream)}) }
    finally { $manifestStream.Dispose() }

    foreach ($dir in Get-ChildItem -LiteralPath $variantDir -Directory -Filter "$hash*") {
        if (Test-Copy $dir.FullName $files) { Write-Output $dir.FullName; return }
    }
    $staging = Get-ChildDirectory $variantDir ('staging-' + [guid]::NewGuid())
    $seen = @{}
    foreach ($entry in $archive.Entries) {
        $name = $entry.FullName.TrimEnd('/')
        Assert-EntryPath $name
        if ($entry.FullName.EndsWith('/')) { continue }
        $expected = $files[$name]
        if (!$expected -or $entry.Length -ne $expected.size) { throw "Unexpected entry: $name" }
        $seen.Add($name, $true)
        $target = Join-Path $staging $name
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $target)
    }
    if (!(Test-Copy $staging $files)) { throw 'Extracted file integrity check failed.' }
    $dest = Join-Path $variantDir $hash
    if ([IO.Directory]::Exists($dest)) { $dest += '-' + [guid]::NewGuid() }
    try { [IO.Directory]::Move($staging,$dest) }
    catch [IO.IOException] { if (!(Test-Copy $dest $files)) { throw } }
    Write-Output $dest
} finally {
    if ($archive) { $archive.Dispose() }
    $stream.Dispose()
}
