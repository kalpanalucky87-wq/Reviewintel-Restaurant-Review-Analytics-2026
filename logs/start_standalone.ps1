# Optional helper to start ReviewIntel FastAPI + 5-hour soak monitor detached from a local PowerShell terminal.
$root = "C:\Users\ADMIN\Documents\Reviewintel-restaurant"
$py = "$root\backend\venv\Scripts\python.exe"
$logs = "$root\logs"
New-Item -ItemType Directory -Force -Path $logs | Out-Null

Start-Process -FilePath $py -ArgumentList "-u -m uvicorn app.main:app --host 127.0.0.1 --port 8000" `
  -WorkingDirectory "$root\backend" `
  -RedirectStandardOutput "$logs\server.log" `
  -RedirectStandardError "$logs\server.log" `
  -WindowStyle Hidden

Start-Sleep -Seconds 5

Start-Process -FilePath $py -ArgumentList "-u `"$logs\soak_monitor.py`"" `
  -WorkingDirectory "$root\backend" `
  -WindowStyle Hidden

Write-Host "Started FastAPI server (port 8000) and soak_monitor.py in background. Watch $logs\soak_test.csv"
