@echo off
setlocal
cd /d "%~dp0"
set "BILLING_NODE=node"
where node.exe >nul 2>nul
if errorlevel 1 (
  set "BILLING_NODE=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
)
"%BILLING_NODE%" start.mjs
if errorlevel 1 (
  echo Billing requires Node.js 22.16+ or Node.js 24.
  pause
)
