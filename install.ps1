<#
.SYNOPSIS
    One-step user-level installer for Grammeron on Windows (no admin rights required).
.EXAMPLE
    irm https://raw.githubusercontent.com/Yoram-Jacobs/Grammeron/main/install.ps1 | iex
#>
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo = 'Yoram-Jacobs/Grammeron'
$ApiUrl = "https://api.github.com/repos/$Repo/releases/latest"
$LatestWebUrl = "https://github.com/$Repo/releases/latest"
$Headers = @{ 'User-Agent' = 'Grammeron-Installer'; 'Accept' = 'application/vnd.github+json' }
$ApiHeaders = @{ 'User-Agent' = 'Grammeron-Installer'; 'Accept' = 'application/vnd.github+json' }
$Token = if ($env:GITHUB_TOKEN) { $env:GITHUB_TOKEN } elseif ($env:GH_TOKEN) { $env:GH_TOKEN } else { $null }
if ($Token) {
    $ApiHeaders['Authorization'] = "Bearer $Token"
}
$InstallDir = Join-Path $env:LOCALAPPDATA 'Grammeron'
$TempDir = Join-Path $env:TEMP ("grammeron-install-" + [Guid]::NewGuid().ToString('N').Substring(0, 8))

function Resolve-LatestReleaseMetadata {
    # Prefer direct GitHub web redirect so unauthenticated shared/CGNAT IPs
    # do not hit api.github.com's 60 requests/hour per-IP rate limit.
    try {
        $req = [System.Net.HttpWebRequest]::Create($LatestWebUrl)
        $req.Method = 'HEAD'
        $req.UserAgent = 'Grammeron-Installer'
        $req.AllowAutoRedirect = $false
        $resp = $req.GetResponse()
        try {
            $location = $resp.Headers['Location']
            if ($location -match '/releases/tag/([^/?#]+)$') {
                $tag = $Matches[1]
                $ver = $tag.TrimStart('v')
                $baseDownload = "https://github.com/$Repo/releases/download/$tag"
                $candidates = @(
                    "Grammeron-$ver-x64-Setup.exe",
                    "Grammeron-$ver-win-x64.zip",
                    "SHA256SUMS-win.txt"
                )
                $assets = @()
                foreach ($name in $candidates) {
                    $url = "$baseDownload/$name"
                    try {
                        $headReq = [System.Net.HttpWebRequest]::Create($url)
                        $headReq.Method = 'HEAD'
                        $headReq.UserAgent = 'Grammeron-Installer'
                        $headReq.AllowAutoRedirect = $true
                        $headResp = $headReq.GetResponse()
                        try {
                            if ([int]$headResp.StatusCode -lt 400) {
                                $assets += [pscustomobject]@{
                                    name                 = $name
                                    browser_download_url = $url
                                }
                            }
                        }
                        finally {
                            $headResp.Dispose()
                        }
                    }
                    catch {
                        # Optional candidate asset does not exist for this release.
                    }
                }
                if ($assets.Count -gt 0) {
                    return [pscustomobject]@{
                        tag_name = $tag
                        assets   = $assets
                    }
                }
            }
        }
        finally {
            $resp.Dispose()
        }
    }
    catch {
        # Fall back to GitHub REST API if web redirect lookup fails.
    }

    return Invoke-RestMethod -Uri $ApiUrl -Headers $ApiHeaders -UseBasicParsing
}

function Verify-Sha256FromRelease {
    param(
        [Parameter(Mandatory = $true)]$Release,
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(Mandatory = $true)][string]$AssetName
    )
    $checksumAssets = @($Release.assets | Where-Object { $_.name -match '^SHA256SUMS.*\.txt$' })
    if ($checksumAssets.Count -eq 0) { return }

    foreach ($checksumAsset in $checksumAssets) {
        $sumFile = Join-Path $TempDir $checksumAsset.name
        Invoke-WebRequest -Uri $checksumAsset.browser_download_url -OutFile $sumFile -Headers $Headers -UseBasicParsing
        $line = Get-Content -Path $sumFile | Where-Object { $_ -match ("(^|\s)" + [Regex]::Escape($AssetName) + "$") } | Select-Object -First 1
        if ($line) {
            $expected = ($line -split '\s+')[0].Trim().ToLowerInvariant()
            $actual = (Get-FileHash -Path $FilePath -Algorithm SHA256).Hash.ToLowerInvariant()
            if ($actual -ne $expected) {
                throw "SHA-256 verification failed for $AssetName! Expected $expected, got $actual."
            }
            Write-Host "Verified SHA-256 for ${AssetName}: $actual" -ForegroundColor Green
            return
        }
    }
}

try {
    New-Item -ItemType Directory -Path $TempDir -Force | Out-Null
    Write-Host "Checking latest Grammeron release from GitHub ($Repo)..." -ForegroundColor Cyan
    $release = Resolve-LatestReleaseMetadata

    $setupAsset = $release.assets | Where-Object { $_.name -like '*Setup*.exe' } | Select-Object -First 1
    if ($setupAsset) {
        $setupPath = Join-Path $TempDir $setupAsset.name
        Write-Host "Downloading $($setupAsset.name)..." -ForegroundColor Cyan
        Invoke-WebRequest -Uri $setupAsset.browser_download_url -OutFile $setupPath -Headers $Headers -UseBasicParsing
        Verify-Sha256FromRelease -Release $release -FilePath $setupPath -AssetName $setupAsset.name
        Write-Host "Launching Grammeron installer ($setupPath)..." -ForegroundColor Green
        Start-Process -FilePath $setupPath
        return
    }

    $zipAsset = $release.assets | Where-Object { $_.name -like 'Grammeron-*-win-x64.zip' } | Select-Object -First 1
    if (-not $zipAsset) {
        throw "No Windows installer or zip archive found in release $($release.tag_name)."
    }

    $zipPath = Join-Path $TempDir $zipAsset.name
    Write-Host "Downloading $($zipAsset.name) ($($release.tag_name))..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri $zipAsset.browser_download_url -OutFile $zipPath -Headers $Headers -UseBasicParsing
    Verify-Sha256FromRelease -Release $release -FilePath $zipPath -AssetName $zipAsset.name

    $running = Get-Process -Name 'Grammeron' -ErrorAction SilentlyContinue
    if ($running) {
        Write-Host 'Stopping running Grammeron instance before updating...' -ForegroundColor Yellow
        $running | Stop-Process -Force
        Start-Sleep -Milliseconds 800
    }

    $extractDir = Join-Path $TempDir 'unpacked'
    Write-Host 'Extracting package...' -ForegroundColor Cyan
    Expand-Archive -Path $zipPath -DestinationPath $extractDir -Force

    $exeCandidate = Get-ChildItem -Path $extractDir -Filter 'Grammeron.exe' -Recurse | Select-Object -First 1
    if (-not $exeCandidate) {
        throw 'Grammeron.exe was not found inside the downloaded archive.'
    }
    $sourceRoot = $exeCandidate.Directory.FullName

    if (Test-Path $InstallDir) {
        Remove-Item -Path $InstallDir -Recurse -Force
    }
    New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
    Copy-Item -Path (Join-Path $sourceRoot '*') -Destination $InstallDir -Recurse -Force

    $installedExe = Join-Path $InstallDir 'Grammeron.exe'
    $wsh = New-Object -ComObject WScript.Shell
    $shortcutTargets = @(
        (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Grammeron.lnk'),
        (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Grammeron.lnk')
    )
    foreach ($lnkPath in $shortcutTargets) {
        $lnkDir = Split-Path -Parent $lnkPath
        if (-not (Test-Path $lnkDir)) {
            New-Item -ItemType Directory -Path $lnkDir -Force | Out-Null
        }
        $shortcut = $wsh.CreateShortcut($lnkPath)
        $shortcut.TargetPath = $installedExe
        $shortcut.WorkingDirectory = $InstallDir
        $shortcut.Description = 'Grammeron - Local-first writing assistant and translator'
        $shortcut.Save()
    }

    Write-Host ''
    Write-Host "Grammeron $($release.tag_name) installed to: $InstallDir" -ForegroundColor Green
    Write-Host 'Shortcuts added to Desktop and Start Menu.' -ForegroundColor Green
    Write-Host 'Starting Grammeron...' -ForegroundColor Cyan
    Start-Process -FilePath $installedExe
}
finally {
    if ($setupAsset) {
        # Leave downloaded Setup executable until user closes or let OS clean TEMP
    } elseif (Test-Path $TempDir) {
        Remove-Item -Path $TempDir -Recurse -Force -ErrorAction SilentlyContinue
    }
}
