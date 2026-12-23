$watcherStartedAt = Get-Date
$workbookPath = 'D:\audioTracker\YouTube_Policy_Category_Search_Results.xlsx'

while ($true) {
  if (Test-Path -LiteralPath $workbookPath) {
    $firstCheck = Get-Item -LiteralPath $workbookPath
    Start-Sleep -Seconds 30
    if (Test-Path -LiteralPath $workbookPath) {
      $secondCheck = Get-Item -LiteralPath $workbookPath
      if (
        $secondCheck.Length -gt 0 -and
        $firstCheck.Length -eq $secondCheck.Length -and
        $secondCheck.LastWriteTime -ge $watcherStartedAt
      ) {
        try {
          $shell = New-Object -ComObject WScript.Shell
          [void]$shell.Popup(
            "The YouTube policy-category search workbook is ready.`n`n$workbookPath",
            0,
            'YouTube search export ready',
            64
          )
        } catch {
          # The workbook remains available at the path above if desktop popups
          # are unavailable in the current Windows session.
        }
        break
      }
    }
  }
  Start-Sleep -Seconds 30
}
