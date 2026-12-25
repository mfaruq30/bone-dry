@echo off
title BONE DRY
cd /d "%~dp0"
where node >nul 2>nul || (echo BONE DRY needs Node.js. Get it from https://nodejs.org and start this again. & pause & exit /b 1)
if not exist node_modules\three\build\three.module.js (echo First start: fetching the three libraries it needs... & call npm install --omit=dev --no-fund --no-audit || (pause & exit /b 1))
node server\index.js %*
if errorlevel 1 pause
