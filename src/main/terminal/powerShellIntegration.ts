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
    $line = & $global:__cubitReadLine @args
    $label = ($line -replace '[\\x00-\\x1f\\x7f-\\x9f]', ' ').Trim()
    [Console]::Write(([char]27).ToString() + "]133;C;cubit=" + $label.Substring(0, [Math]::Min(1024, $label.Length)) + [char]7)
    $line
  }
  [Console]::Write(([char]27).ToString() + "]633;P;cubitClear=1" + [char]7)
}
`
