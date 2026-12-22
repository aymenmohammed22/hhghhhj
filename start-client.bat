@echo off
chcp 65001 >nul
cd /d "%~dp0"
title OmniFly Pro ERP - جهاز فرعي (Client Device)

echo =======================================================
echo    OmniFly Pro ERP - تطبيق العميل للأجهزة الفرعية (LAN Client)
echo =======================================================
echo.

rem قراءة آخر عنوان خادم محفوظ
set "SERVER_IP="
if exist "%APPDATA%\OmniSystem_Client_Server.txt" (
    set /p SERVER_IP=<"%APPDATA%\OmniSystem_Client_Server.txt"
)

if not defined SERVER_IP (
    set "SERVER_IP=192.168.1.100"
)

echo يرجى التأكد من تشغيل الجهاز الرئيسي (Main Server) على نفس الشبكة المحلية.
echo.
echo عنوان IP الخادم الرئيسي الحالي: [%SERVER_IP%]
set /p USER_INPUT="أدخل عنوان IP الخادم الرئيسي (أو اضغط Enter للاستمرار بالافتراضي): "

if defined USER_INPUT (
    set "SERVER_IP=%USER_INPUT%"
    echo %USER_INPUT%>"%APPDATA%\OmniSystem_Client_Server.txt"
)

rem فحص الاتصال بالخادم الرئيسي
echo.
echo [1/2] التحقق من الاتصال بالخادم الرئيسي (%SERVER_IP%:3000)...
powershell -Command "$client = New-Object System.Net.Sockets.TcpClient; try { $client.Connect('%SERVER_IP%', 3000); Write-Host '[OK] الاتصال بالخادم الرئيسي سليم وناجح!' -ForegroundColor Green; $client.Close(); exit 0 } catch { Write-Host '[تنبيه] تعذر الاتصال بالمنفذ 3000 على الخادم. يرجى التأكد من تشغيل start-server.bat على الجهاز الرئيسي.' -ForegroundColor Yellow; exit 1 }"

echo.
echo [2/2] فتح واجهة العميل للاتصال بالخادم الرئيسي...
set "CLIENT_URL=http://%SERVER_IP%:3000/login?mode=client"

rem إذا كان تطبيق Electron المكتبي متاحاً، يتم تشغيله بوضع العميل
if exist "electron-main.cjs" (
    where npx >nul 2>&1
    if not errorlevel 1 (
        npx electron electron-main.cjs --client --server=http://%SERVER_IP%:3000
        exit /b 0
    )
)

rem التشغيل التلقائي عبر المتصفح الافتراضي في وضع تطبيق الويب
start "" "%CLIENT_URL%"
echo.
echo =======================================================
echo  تم فتح شاشة العميل بنجاح: %CLIENT_URL%
echo  جميع العمليات والمعاملات مرتبطة بالقاعدة المركزية مباشرة.
echo =======================================================
timeout /t 5 >nul
exit /b 0
