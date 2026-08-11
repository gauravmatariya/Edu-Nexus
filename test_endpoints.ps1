$sw = [Diagnostics.Stopwatch]::StartNew()
try {
    $res = Invoke-WebRequest -Uri "https://edu-nexus-backend.onrender.com/api/health" -Method GET -TimeoutSec 120
    $sw.Stop()
    Write-Host "NODE HEALTH: PASS"
    Write-Host "HTTP STATUS: $($res.StatusCode)"
    Write-Host "RESPONSE TIME: $($sw.Elapsed.TotalSeconds)s"
} catch {
    $sw.Stop()
    Write-Host "NODE HEALTH: FAIL"
    Write-Host "ERROR: $($_.Exception.Message)"
}

$sw.Restart()
try {
    $res2 = Invoke-WebRequest -Uri "https://edunexus-ai-backend.onrender.com/api/v1/health" -Method GET -TimeoutSec 120
    $sw.Stop()
    Write-Host "PYTHON HEALTH: PASS"
    Write-Host "HTTP STATUS: $($res2.StatusCode)"
    Write-Host "RESPONSE TIME: $($sw.Elapsed.TotalSeconds)s"
} catch {
    $sw.Stop()
    Write-Host "PYTHON HEALTH: FAIL"
    Write-Host "ERROR: $($_.Exception.Message)"
}
