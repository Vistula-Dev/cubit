export const powerShellIntegration = `
$global:__cubitPrompt = $function:prompt
function global:prompt {
  $text = & $global:__cubitPrompt
  ([char]27).ToString() + "]133;A" + [char]7 + $text
}
if (Get-Command Set-PSReadLineKeyHandler -ErrorAction SilentlyContinue) {
  Set-PSReadLineKeyHandler -Chord 'Ctrl+Alt+Shift+F12' -ScriptBlock {
    [Microsoft.PowerShell.PSConsoleReadLine]::ClearScreen()
  }
  $global:__cubitReadLine = $function:PSConsoleHostReadLine
  function global:PSConsoleHostReadLine {
    try { & $global:__cubitReadLine @args }
    finally { [Console]::Write(([char]27).ToString() + "]133;C" + [char]7) }
  }
  [Console]::Write(([char]27).ToString() + "]633;P;cubitClear=1" + [char]7)
}
`
