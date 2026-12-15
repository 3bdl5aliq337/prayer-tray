# Until the app has a real installer: Start menu and "start with Windows" shortcuts for this folder, then start it.
# Run from the user's own PowerShell (not from inside another app), so the shortcuts land in the real Start menu.
$app = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $app 'node_modules\electron\dist\electron.exe'
$ico = Join-Path $app 'assets\icon.ico'
if (-not (Test-Path $exe)) { Write-Host "Electron is missing: run 'npm install' in $app first."; exit 1 }
$shell = New-Object -ComObject WScript.Shell
$places = @(
  (Join-Path ([Environment]::GetFolderPath('Programs')) 'Prayer Tray.lnk'),   # Start menu
  (Join-Path ([Environment]::GetFolderPath('Startup')) 'Prayer Tray.lnk')     # starts with Windows
)
foreach ($p in $places) {
  $s = $shell.CreateShortcut($p)
  $s.TargetPath = $exe
  $s.Arguments = '"' + $app + '"'
  $s.WorkingDirectory = $app
  $s.IconLocation = $ico
  $s.Description = 'Prayer times in the tray'
  $s.Save()
  Write-Host "made $p"
}
$running = Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.ExecutablePath -like "$app*" }
if (-not $running) { Start-Process $exe -ArgumentList ('"' + $app + '"') -WorkingDirectory $app; Write-Host 'Prayer Tray started: look for the crescent by the clock (it may be under the ^ arrow).' }
else { Write-Host 'Prayer Tray is already running.' }
