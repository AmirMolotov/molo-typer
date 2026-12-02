param(
    [string]$Compiler = "ISCC.exe"
)

$ErrorActionPreference = "Stop"
$repo = Split-Path -Parent $PSScriptRoot
$bootstrapper = Join-Path ([IO.Path]::GetTempPath()) ("molo-webview2-" + [guid]::NewGuid() + ".exe")

Push-Location -LiteralPath $repo
try {
    $metadata = cargo metadata --no-deps --locked --format-version 1
    if ($LASTEXITCODE -ne 0) { throw "Could not read the package version." }
    $version = ($metadata | ConvertFrom-Json).packages.Where({ $_.name -eq "molo-typer" }).version

    cargo build --release --locked
    if ($LASTEXITCODE -ne 0) { throw "The Windows release build failed." }

    Invoke-WebRequest -Uri "https://go.microsoft.com/fwlink/p/?LinkId=2124703" -OutFile $bootstrapper
    $signature = Get-AuthenticodeSignature -FilePath $bootstrapper
    if ($signature.Status -ne "Valid" -or $signature.SignerCertificate.Subject -notmatch '(^|, )O=Microsoft Corporation(,|$)') {
        throw "The WebView2 bootstrapper must have a valid Microsoft signature."
    }

    & $Compiler "/DAppVersion=$version" "/DWebViewBootstrapper=$bootstrapper" (Join-Path $PSScriptRoot "molo-typer.iss")
    if ($LASTEXITCODE -ne 0) { throw "Inno Setup could not build the installer." }
}
finally {
    Pop-Location
    if (Test-Path -LiteralPath $bootstrapper) { Remove-Item -LiteralPath $bootstrapper }
}
