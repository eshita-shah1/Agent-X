@echo off
title Agent-X - Historical Paper Trading Simulation
cd /d "%~dp0backend"
"%~dp0.venv\Scripts\python.exe" -m app.demo run %*
if errorlevel 1 pause
