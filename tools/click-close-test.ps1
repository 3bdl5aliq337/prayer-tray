# Dev check: opens a card (default: the Read window), clicks its close button with a real mouse click, and reports
# whether the window closed. Usage: tools\click-close-test.ps1 [-mode read-asr|asr|...]. Stops any running copy first.
﻿param([string]$mode = "read-asr")
Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.ExecutablePath -like '*prayer-tray*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Set-Location (Split-Path -Parent $PSScriptRoot)
$log = "$env:TEMP\prayer-read.log"; Remove-Item $log -ErrorAction SilentlyContinue
Start-Process .\node_modules\electron\dist\electron.exe -ArgumentList ".","--test=$mode" -RedirectStandardOutput $log -RedirectStandardError "$log.err"
Start-Sleep -Seconds 7
$line = (Get-Content $log | Select-String 'reachable at|covered' | Select-Object -Last 1).Line
$line
Add-Type @"
using System; using System.Runtime.InteropServices;
public class W {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc p, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, IntPtr e);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public struct RECT { public int L, T, R, B; }
}
"@
[W]::SetProcessDPIAware() | Out-Null
$pids = (Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.ExecutablePath -like '*prayer-tray*' }).ProcessId
$script:found = @()
$cb = [W+EnumProc]{ param($h,$l) $p=0; [W]::GetWindowThreadProcessId($h,[ref]$p) | Out-Null; if ($pids -contains $p -and [W]::IsWindowVisible($h)) { $r = New-Object W+RECT; [W]::GetWindowRect($h,[ref]$r) | Out-Null; if (($r.R-$r.L) -gt 300) { $script:found += ,@($h,$r.L,$r.T,$r.R,$r.B) } }; $true }
[W]::EnumWindows($cb,[IntPtr]::Zero) | Out-Null
"windows before: $($script:found.Count)"
if ($script:found.Count -ge 1 -and $line -match 'at ([\d.]+) ([\d.]+)') {
  $w = $script:found[0]; $x = [int]($w[1] + [double]$Matches[1]*($w[3]-$w[1])); $y = [int]($w[2] + [double]$Matches[2]*($w[4]-$w[2]))
  [W]::SetCursorPos($x,$y) | Out-Null; Start-Sleep -Milliseconds 300
  [W]::mouse_event(2,0,0,0,[IntPtr]::Zero); Start-Sleep -Milliseconds 60; [W]::mouse_event(4,0,0,0,[IntPtr]::Zero)
  Start-Sleep -Seconds 2
  $script:found = @(); [W]::EnumWindows($cb,[IntPtr]::Zero) | Out-Null
  "windows after click: $($script:found.Count)"
}
Get-Content $log -Tail 3; Get-Content "$log.err" -Tail 5
