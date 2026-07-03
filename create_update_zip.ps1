## create_update_zip.ps1
# 1. Ensure no Electron processes are running
Get-Process -Name electron, Aterra -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 2

$temp = "$PSScriptRoot\temp-update"
# Clean any previous temporary folder
Remove-Item -Recurse -Force $temp -ErrorAction SilentlyContinue
# Create required directories
New-Item -ItemType Directory -Force -Path "$temp\app","$temp\src" | Out-Null

# Copy compiled .jsc files
Copy-Item -Path "app\*.jsc" -Destination "$temp\app\" -ErrorAction SilentlyContinue
# Copy essential plain‑JS files (all preloads)
Copy-Item -Path "app\*preload.js","app\preload.js" -Destination "$temp\app\" -ErrorAction SilentlyContinue

# Copy UI HTML files
Copy-Item -Path "src\*.html" -Destination "$temp\src\" -ErrorAction SilentlyContinue
# Copy assets files (icons)
Copy-Item -Path "assets" -Destination "$temp\" -Recurse -Force
# Copy package.json
Copy-Item -Path "package.json" -Destination $temp -ErrorAction SilentlyContinue

# Wait for file handles to be released
Start-Sleep -Seconds 2

# Read version dynamically from package.json
$packageJson = Get-Content -Raw -Path "$PSScriptRoot\package.json" | ConvertFrom-Json
$version = $packageJson.version

# Remove old zip if it exists in the root folder
$targetZip = "$PSScriptRoot\update-v$version.zip"
if (Test-Path $targetZip) { Remove-Item $targetZip -Force }

# Create the zip archive in the root folder
Compress-Archive -Path "$temp\*" -DestinationPath $targetZip -Force

# Compute SHA‑256 checksum and output it
$hash = Get-FileHash -Algorithm SHA256 $targetZip
Write-Output "SHA256CHECKSUM=$($hash.Hash)"

# Clean up temporary folder
Remove-Item -Recurse -Force $temp -ErrorAction SilentlyContinue
