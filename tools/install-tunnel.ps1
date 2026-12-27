# Install a project-local build. No administrator privileges or system service.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$version = '2026.12.2'
$sha256 = '6957105acaf646bd45a85f651057bde93738a7124dc41d6324f8abfe530a7264'
$folder = Join-Path (Split-Path -Parent $PSScriptRoot) '.runtime'
New-Item -ItemType Directory -Path $folder -Force | Out-Null
$exe = Join-Path $folder 'cloudflared.exe'
if ((Test-Path -LiteralPath $exe) -and ((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash -eq $sha256)) {
    Write-Output "CoInk cloudflared $version already installed"
    return
}
$tmp = Join-Path $folder ("cloudflared-" + [System.Guid]::NewGuid().ToString() + '.part')
try {
    $url = "https://github.com/cloudflare/cloudflared/releases/download/$version/cloudflared-windows-amd64.exe"
    Invoke-WebRequest -Uri $url -OutFile $tmp -UseBasicParsing -TimeoutSec 180
    if ((Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash -ne $sha256) {
        throw 'Cloudflare release checksum mismatch'
    }
    Move-Item -LiteralPath $tmp -Destination $exe -Force
    Write-Output "Installed cloudflared $version for CoInk"
} finally {
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp }
}
