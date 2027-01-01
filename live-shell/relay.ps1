# Carries browser messages between stdin/stdout and Chrome on this Windows PC (one JSON message per line).
# live-shell.mjs starts it when it runs in WSL, which cannot reach Chrome's local port.
param([string]$ProfileDir = "$env:LOCALAPPDATA\Google\Chrome\User Data")
$ErrorActionPreference = 'Stop'
$utf8 = New-Object Text.UTF8Encoding $false
$none = [Threading.CancellationToken]::None
$port, $path = [IO.File]::ReadAllLines("$ProfileDir\DevToolsActivePort")
$ws = New-Object Net.WebSockets.ClientWebSocket
$connected = $ws.ConnectAsync([Uri]"ws://127.0.0.1:$port$path", $none)
if (-not $connected.Wait(1000)) { # Chrome asks a person first. The question can be behind other windows, so bring it to the front
    $chrome = Get-Process chrome -ErrorAction SilentlyContinue | Where-Object MainWindowHandle -ne 0 | Select-Object -First 1
    if ($chrome) { [void](New-Object -ComObject WScript.Shell).AppActivate($chrome.Id) }
    if (-not $connected.Wait(300000)) { exit 1 }
}

$in = New-Object IO.StreamReader ([Console]::OpenStandardInput()), $utf8
$out = New-Object IO.StreamWriter ([Console]::OpenStandardOutput()), $utf8
$out.AutoFlush = $true
$out.WriteLine('{}') # connected
$buffer = New-Object byte[] 1048576
$part = New-Object ArraySegment[byte] -ArgumentList @(, $buffer)
$message = New-Object IO.MemoryStream
$typed = $in.ReadLineAsync()
$received = $ws.ReceiveAsync($part, $none)
while ($ws.State -eq 'Open') {
    if ([Threading.Tasks.Task]::WaitAny([Threading.Tasks.Task[]]@($typed, $received)) -eq 0) {
        if ($null -eq $typed.Result) { break }
        $bytes = $utf8.GetBytes($typed.Result)
        $ws.SendAsync((New-Object ArraySegment[byte] -ArgumentList @(, $bytes)), 'Text', $true, $none).Wait()
        $typed = $in.ReadLineAsync()
    } else {
        $message.Write($buffer, 0, $received.Result.Count)
        if ($received.Result.EndOfMessage) { $out.WriteLine($utf8.GetString($message.ToArray())); $message.SetLength(0) }
        $received = $ws.ReceiveAsync($part, $none)
    }
}
$ws.Dispose()
