@echo off
title Hushwater
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
if exist "node_modules\ws" goto play
echo Getting Hushwater ready. This only happens once.
call npm install --omit=dev --no-audit --no-fund
if errorlevel 1 goto failed
:play
node "scripts\play-online.js"
pause
exit /b
:nonode
echo Node.js is not on this computer yet.
echo Install the LTS version from https://nodejs.org and then open this file again.
pause
exit /b
:failed
echo Setup did not finish. Check your internet connection and open this file again.
pause
