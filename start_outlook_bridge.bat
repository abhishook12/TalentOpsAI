@echo off
cd /d "%~dp0"
title TalentOps - Local Outlook Bridge
echo ====================================================================
echo   TalentOps Local Outlook Bridge
echo   - Uses YOUR logged-in Outlook Classic on this PC
echo   - NO Outlook email password needed
echo   - Real sender address + lands in Outlook Sent Items
echo ====================================================================
echo.
python -c "import win32com.client, requests, uvicorn, fastapi" 2>nul
if errorlevel 1 (
    echo Installing small helper packages - no admin needed...
    python -m pip install --user pywin32 requests uvicorn fastapi
    echo.
)
python -u "%~dp0backend\app\scripts\local_outlook_bridge.py" --api-url https://talentopsai-1.onrender.com
echo.
pause
