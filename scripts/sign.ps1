# Self-signed code signing for Remote Desktop (own-machines use).
# Creates a 10-year code-signing cert in CurrentUser\My if missing (private key
# stays in the Windows cert store - no .pfx on disk), exports the PUBLIC .cer
# for trusting on other machines, then signs the given files with signtool
# (SHA256 + RFC3161 timestamp so signatures survive cert expiry).
#
# Usage: powershell -ExecutionPolicy Bypass -File scripts\sign.ps1 <file> [<file> ...]

param([Parameter(ValueFromRemainingArguments=$true)][string[]]$Files)

$ErrorActionPreference = 'Stop'
$Subject = 'CN=Remote Desktop, O=Remote Desktop'
$CerOut  = Join-Path $PSScriptRoot '..\build\RemoteDesktop-codesign.cer'

# --- find or create the cert ---
$cert = Get-ChildItem Cert:\CurrentUser\My |
        Where-Object { $_.Subject -eq $Subject -and $_.NotAfter -gt (Get-Date) } |
        Sort-Object NotAfter -Descending | Select-Object -First 1
if (-not $cert) {
  Write-Host "Tao code-signing cert moi (10 nam)..."
  $cert = New-SelfSignedCertificate -Type CodeSigningCert -Subject $Subject `
            -KeyUsage DigitalSignature -KeySpec Signature -KeyExportPolicy Exportable `
            -HashAlgorithm SHA256 -CertStoreLocation Cert:\CurrentUser\My `
            -NotAfter (Get-Date).AddYears(10) `
            -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3')
}
Write-Host ("Cert thumbprint: {0}" -f $cert.Thumbprint)
Write-Host ("Het han       : {0}" -f $cert.NotAfter)

# --- export public .cer (for trust-cert.ps1 on each machine) ---
Export-Certificate -Cert $cert -FilePath $CerOut -Force | Out-Null
Write-Host ("Public cert -> {0}" -f (Resolve-Path $CerOut))

# --- locate signtool ---
$signtool = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin\*\x64\signtool.exe' -ErrorAction SilentlyContinue |
            Sort-Object FullName -Descending | Select-Object -First 1
if (-not $signtool) { throw 'signtool.exe not found (Windows SDK).' }

$ts = @('http://timestamp.digicert.com','http://timestamp.sectigo.com','http://ts.ssl.com')

foreach ($f in $Files) {
  if (-not (Test-Path $f)) { Write-Warning "Bo qua (khong thay): $f"; continue }
  $signed = $false
  foreach ($url in $ts) {
    & $signtool.FullName sign /fd SHA256 /sha1 $cert.Thumbprint /s My `
        /tr $url /td SHA256 /d 'Remote Desktop' $f
    if ($LASTEXITCODE -eq 0) { $signed = $true; break }
    Write-Warning "Timestamp $url that bai, thu server khac..."
  }
  if (-not $signed) {
    Write-Warning "Khong timestamp duoc (offline?) - ky KHONG timestamp."
    & $signtool.FullName sign /fd SHA256 /sha1 $cert.Thumbprint /s My /d 'Remote Desktop' $f
    if ($LASTEXITCODE -ne 0) { throw "Ky that bai: $f" }
  }
  & $signtool.FullName verify /pa $f | Out-Null
  Write-Host ("Da ky: {0}" -f $f)
}
