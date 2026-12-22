@echo off
chcp 65001 >nul
cd /d "%~dp0"
title OmniFly Pro ERP - الجهاز الرئيسي (Main Server)

echo =======================================================
echo    OmniFly Pro ERP - تشغيل الجهاز الرئيسي (Main Server)
echo =======================================================
echo.
echo [1/3] فحص توفر Node.js...
where node >nul 2>&1
if errorlevel 1 (
    echo [خطأ] Node.js غير مثبت على هذا الجهاز! يرجى تثبيته أولاً.
    pause
    exit /b 1
)

echo [2/3] تحديد عنوان IP المحلي للجهاز الرئيسي في الشبكة:
for /f "tokens=4" %%a in ('route print 0.0.0.0 2^>nul ^| findstr /r "^[ ]*0.0.0.0[ ]*0.0.0.0"') do set "LOCAL_LAN_IP=%%a"

echo.
echo =======================================================
echo  عنوان اتصال الأجهزة الفرعية بالخادم الرئيسي:
if defined LOCAL_LAN_IP (
    echo  http://%LOCAL_LAN_IP%:3000
) else (
    echo  http://localhost:3000
)
echo =======================================================
echo.

echo [3/3] جاري إقلاع الخادم وقاعدة البيانات المركزية الموحدة...
set "OMNI_MODE=server"
set "OMNI_LAN_HOST=0.0.0.0"
set "PORT=3000"

rem فحص وجود الحزمة المجمعة
if exist "dist\server.cjs" (
    start "" http://127.0.0.1:3000
    node dist\server.cjs
) else (
    start "" http://127.0.0.1:3000
    call npm run dev
)

pause
