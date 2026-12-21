@echo off
title TalentOps - Local Outlook Bridge (No Email Password Needed)
echo ====================================================================
echo   TalentOps Local Outlook Bridge
echo   - Sends emails through YOUR logged-in Outlook app on this PC
echo   - NO Outlook email password needed
echo   - Real sender address (zero outlook_XXXX addresses)
echo   - Every email lands directly in your Outlook Sent Items
echo ====================================================================
echo.
python -c "import win32com.client, requests, uvicorn" 2>nul
if errorlevel 1 (
    echo Installing required helper packages (no admin needed)...
    python -m pip install --user pywin32 requests uvicorn fastapi
    echo.
)
python "%~dp0backend\app\scripts\local_outlook_bridge.py" --api-url https://talentopsai-1.onrender.com
pause
