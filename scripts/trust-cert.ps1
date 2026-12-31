# Run ONCE per machine, as Administrator, to trust the Remote Desktop
# code-signing certificate. After this, the signed Setup.exe / app shows a
# known publisher and no "Unknown publisher" / SmartScreen warning on THIS machine.
#
# Usage (elevated PowerShell):
#   powershell -ExecutionPolicy Bypass -File scripts\trust-cert.ps1
# Or point at the .cer explicitly:
#   powershell -ExecutionPolicy Bypass -File trust-cert.ps1 -Cer C:\path\RemoteDesktop-codesign.cer

param([string]$Cer = (Join-Path $PSScriptRoot '..\build\RemoteDesktop-codesign.cer'))

$ErrorActionPreference = 'Stop'

# require admin
$admin = ([Security.Principal.WindowsPrincipal] `
          [Security.Principal.WindowsIdentity]::GetCurrent()
         ).IsInRole([Security.Principal.WindowsBuiltinRole]::Administrator)
if (-not $admin) { throw 'Phai chay PowerShell voi quyen Administrator.' }

if (-not (Test-Path $Cer)) { throw "Khong thay file cert: $Cer" }
$Cer = (Resolve-Path $Cer).Path

# Trusted Root (so the cert chain is valid) + Trusted Publishers (so the
# publisher is recognised and SmartScreen/UAC stop warning).
Import-Certificate -FilePath $Cer -CertStoreLocation Cert:\LocalMachine\Root          | Out-Null
Import-Certificate -FilePath $Cer -CertStoreLocation Cert:\LocalMachine\TrustedPublisher | Out-Null

Write-Host "Da tin tuong chung chi Remote Desktop tren may nay."
Write-Host "Tu gio Setup.exe / app da ky se khong con canh bao Unknown publisher."
