param(
  [Parameter(Mandatory=$true)][string]$Name,
  [Parameter(Mandatory=$true)][string]$BatchJson
)
# Registers + starts ONE scheduled task for ONE batch. Same pattern as the
# 'Axon HiDream download' task: Interactive principal (user ale), so it lives in
# Alejandro's logon session, not in the ssh session -> survives ssh closing / the
# laptop sleeping. run_batch.py deletes this task itself when the batch ends.
$ErrorActionPreference = 'Stop'
$root   = 'E:\ComfyUI_windows_portable'
$py     = "$root\python_embeded\pythonw.exe"      # pythonw: no console window pops on his desktop
$runner = "$root\_runner\run_batch.py"
$task   = "StoryTown batch $Name"

$existing = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
if ($existing) {
  if ($existing.State -eq 'Running') { Write-Output "ALREADY RUNNING: $task"; exit 3 }
  Unregister-ScheduledTask -TaskName $task -Confirm:$false
}
$action    = New-ScheduledTaskAction -Execute $py -Argument "`"$runner`" `"$BatchJson`" --task-name `"$task`"" -WorkingDirectory (Split-Path $BatchJson)
$principal = New-ScheduledTaskPrincipal -UserId 'ale' -LogonType Interactive -RunLevel Highest
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
               -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable
Register-ScheduledTask -TaskName $task -Action $action -Principal $principal -Settings $settings `
  -Description "StoryTown render batch '$Name' (auto-deleted when done). Laptop: scripts/render-box/batch-status.sh $Name" | Out-Null
Start-ScheduledTask -TaskName $task
Start-Sleep -Seconds 3
$t = Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
if ($t) { Write-Output "STARTED: $task (state $($t.State))" } else { Write-Output "STARTED+ALREADY FINISHED: $task" }
