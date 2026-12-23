$dataDirectory = Join-Path ([System.IO.Path]::GetTempPath()) 'audioTracker-youtube-policy-query-export-14880'
$statePath = Join-Path $dataDirectory 'state.json'
$summaryPath = Join-Path $dataDirectory 'summary.jsonl'
$workbookPath = 'D:\audioTracker\YouTube_Policy_Category_Search_Results_14880.xlsx'
$totalQueries = 14880

while ($true) {
  Clear-Host
  Write-Host 'YouTube policy-category search collection' -ForegroundColor Cyan
  Write-Host "Updated: $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')"
  Write-Host ''

  if (-not (Test-Path -LiteralPath $statePath)) {
    Write-Host 'No collector checkpoint found yet.' -ForegroundColor Yellow
  } else {
    $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
    $completedQueries = if ($null -ne $state.completedCount) { [int]$state.completedCount } else { [int]$state.nextQuery }
    $percent = [math]::Round(100 * $completedQueries / $totalQueries, 1)
    $summaryRows = @()
    if (Test-Path -LiteralPath $summaryPath) {
      $summaryRows = @(Get-Content -LiteralPath $summaryPath | ForEach-Object {
        if ($_) { $_ | ConvertFrom-Json }
      })
    }
    $exact50 = @($summaryRows | Where-Object status -eq 'complete').Count
    $fewer = @($summaryRows | Where-Object status -eq 'fewer_than_50').Count
    $errors = @($summaryRows | Where-Object { $_.status -in @('error', 'partial_error') }).Count
    $resultCount = ($summaryRows | Measure-Object -Property resultsCollected -Sum).Sum
    if ($null -eq $resultCount) { $resultCount = 0 }

    Write-Host ("Progress: {0}/{1} queries ({2}%)" -f $completedQueries, $totalQueries, $percent) -ForegroundColor Green
    Write-Host 'Workers: 16'
    Write-Host "Results collected: $resultCount"
    Write-Host "Queries with 50 results: $exact50"
    Write-Host "Queries with fewer than 50: $fewer"
    Write-Host "Queries with errors: $errors"
    Write-Host ''
    if ($summaryRows.Count -gt 0) {
      $last = $summaryRows[-1]
      Write-Host "Last completed: $($last.language) / $($last.category) / query $($last.categoryQueryNumber)"
      Write-Host "Query: $($last.query)"
      Write-Host "Last result count: $($last.resultsCollected) ($($last.status))"
    }
  }

  if (Test-Path -LiteralPath $workbookPath) {
    $workbook = Get-Item -LiteralPath $workbookPath
    Write-Host ''
    Write-Host "Workbook exists: $($workbook.FullName) ($([math]::Round($workbook.Length / 1MB, 2)) MB)" -ForegroundColor Green
  } else {
    Write-Host ''
    Write-Host 'Workbook is not ready yet.' -ForegroundColor DarkYellow
  }

  if ((Test-Path -LiteralPath $statePath) -and $completedQueries -ge $totalQueries -and (Test-Path -LiteralPath $workbookPath)) {
    Write-Host ''
    Write-Host 'Collection and workbook export are complete.' -ForegroundColor Green
    break
  }

  Write-Host ''
  Write-Host 'Refreshing in 10 seconds. Press Ctrl+C to close this status window; the collector is separate.'
  Start-Sleep -Seconds 10
}
