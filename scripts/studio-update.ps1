param([switch]$Enable, [switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
$repo = 'ramongranda/agent-memory-studio'
$base = Join-Path $env:LOCALAPPDATA 'AgentMemoryStudio'
New-Item -Type Directory -Force $base | Out-Null
if ($Enable) {
    $script = Join-Path $base 'studio-update.ps1'
    Copy-Item $PSCommandPath $script -Force
    $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -File "' + $script + '"')
    Register-ScheduledTask -TaskName 'Agent Memory Studio update' -Action $action -Trigger (New-ScheduledTaskTrigger -Daily -At 12:00) -Force
    exit
}
$run = gh run list -R $repo -w desktop.yml -b main -e push -s success -L 1 --json databaseId,headSha | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$run.databaseId -or !$run.headSha) { throw 'No build available' }
$marker = Join-Path $base 'run'
if ((Test-Path $marker) -and ([long](Get-Content $marker) -ge [long]$run.databaseId)) { exit }
$tmp = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
New-Item -ItemType Directory $tmp | Out-Null
try {
    gh run download $run.databaseId -R $repo -n Studio-Windows-x64 -D $tmp
    if ($LASTEXITCODE -ne 0) { throw 'Download failed' }
    $zip = Join-Path $tmp 'agent-memory-studio-windows-x64.zip'
    gh attestation verify $zip -R $repo --signer-workflow "$repo/.github/workflows/desktop.yml" --source-ref refs/heads/main --source-digest $run.headSha --deny-self-hosted-runners
    if ($LASTEXITCODE -ne 0) { throw 'Unverified package' }
    if ($VerifyOnly) { exit }
    Expand-Archive $zip -DestinationPath $base -Force
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Programs')) 'Agent Memory Studio.lnk'))
    $shortcut.TargetPath = Join-Path $base 'agent-memory-studio.exe'
    $shortcut.Save()
    Set-Content $marker $run.databaseId
} finally {
    Remove-Item -LiteralPath $tmp -Recurse -Force
}
