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

# Windows PowerShell 5.1 also runs on hosts with the legacy Win32/.NET path limits.
$legacyPaths = $false
if ($env:OS -eq 'Windows_NT') {
    $block = $false
    $legacy = $false
    [void][AppContext]::TryGetSwitch('Switch.System.IO.BlockLongPaths',[ref]$block)
    [void][AppContext]::TryGetSwitch('Switch.System.IO.UseLegacyPathHandling',[ref]$legacy)
    $longPaths = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem' -Name LongPathsEnabled -ErrorAction SilentlyContinue).LongPathsEnabled
    $legacyPaths = $block -or $legacy -or $longPaths -ne 1
}

function Assert-PathLength([string]$Path, [bool]$Directory) {
    if ($legacyPaths -and (($Directory -and $Path.Length -ge 248) -or $Path.Length -ge 260)) {
        throw 'This Windows host has legacy path limits. Move the project to a shorter root such as C:\p and retry. The verified ZIP can be reused.'
    }
}

function Assert-PackagePaths([string]$Root, $Files) {
    foreach ($name in $Files.Keys) {
        $planned = [IO.Path]::Combine($Root, $name)
        Assert-PathLength $planned $false
        Assert-PathLength ([IO.Path]::GetDirectoryName($planned)) $true
    }
}

function Clear-Staging([string]$Path, $OwnedFiles) {
    # Only descend into ordinary directories. Keep unexpected files/links and their parent directories.
    Assert-PlainItem $Path
    foreach ($item in Get-ChildItem -LiteralPath $Path -Force) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue }
        if ($item.PSIsContainer) { Clear-Staging $item.FullName $OwnedFiles }
        elseif ($OwnedFiles.Contains($item.FullName)) { [IO.File]::Delete($item.FullName) }
    }
    if (!(Get-ChildItem -LiteralPath $Path -Force | Select-Object -First 1)) { [IO.Directory]::Delete($Path) }
}

function Get-ChildDirectory([string]$Parent, [string]$Name) {
    $path = Join-Path $Parent $Name
    if (Test-Path -LiteralPath $path) { Assert-PlainItem $path }
    return [IO.Directory]::CreateDirectory($path).FullName
}

function Assert-EntryPath([string]$Name) {
    if ($Name -match '[\\:\x00-\x1f<>|"?*]') { throw 'Invalid archive entry.' }
    foreach ($p in $Name.Split('/')) {
        if ($p.Length -gt 255) { throw 'Archive file names must fit in 255 characters on Windows.' }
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
$planned = $workspace
foreach ($segment in @('.plugway','skills',$SkillFolder,$Revision,$Variant,$hash)) {
    $planned = [IO.Path]::Combine($planned, $segment)
    Assert-PathLength $planned $true
}
Assert-PathLength ([IO.Path]::Combine($workspace,'.plugway','archives',"$hash.zip")) $false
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
$staging = $null
$stageName = 'staging-' + [guid]::NewGuid()
$ownedFiles = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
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

    $dest = [IO.Path]::Combine($variantDir, $hash)
    Assert-PackagePaths $dest $files
    foreach ($dir in Get-ChildItem -LiteralPath $variantDir -Directory -Filter "$hash*") {
        if (Test-Copy $dir.FullName $files) { Write-Output $dir.FullName; return }
    }
    if (Test-Path -LiteralPath $dest) {
        $dest += '-' + [guid]::NewGuid()
        Assert-PackagePaths $dest $files
    }
    $stagePath = Join-Path $variantDir $stageName
    if (Test-Path -LiteralPath $stagePath) { throw 'Staging path already exists. Retry preparation.' }
    $staging = [IO.Directory]::CreateDirectory($stagePath).FullName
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
        $out = [IO.File]::Open($target, [IO.FileMode]::CreateNew)
        try {
            [void]$ownedFiles.Add([IO.Path]::GetFullPath($target))
            $entryStream = $entry.Open()
            try { $entryStream.CopyTo($out) } finally { $entryStream.Dispose() }
        } finally { $out.Dispose() }
    }
    if (!(Test-Copy $staging $files)) { throw 'Extracted file integrity check failed.' }
    try { [IO.Directory]::Move($staging,$dest); $staging = $null }
    catch [IO.IOException] { if (!(Test-Copy $dest $files)) { throw } }
    Write-Output $dest
} finally {
    if ($archive) { $archive.Dispose() }
    $stream.Dispose()
    if ($staging) {
        try {
            $expectedStage = [IO.Path]::GetFullPath([IO.Path]::Combine($variantDir, $stageName))
            if ($staging -ne $expectedStage) { throw 'Unexpected staging root.' }
            foreach ($parent in @($managed,$skills,$package,$revisionDir,$variantDir)) { Assert-PlainItem $parent }
            Clear-Staging $staging $ownedFiles
        } catch { Write-Warning 'Could not remove the private staging directory safely.' }
    }
}
