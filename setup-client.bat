@echo off
chcp 65001 >nul
cd /d "%~dp0"
title OmniFly Pro ERP - معالج تثبيت وتهيئة الجهاز الفرعي (Client Setup)

echo =======================================================
echo    OmniFly Pro ERP - معالج تهيئة الجهاز الفرعي (LAN Client)
echo =======================================================
echo.
echo هذا المعالج يقوم بتهيئة هذا الجهاز للاتصال بالجهاز الرئيسي (Main Server)
echo دون الحاجة لتثبيت أي خادم محلي أو قاعدة بيانات مستقلة على هذا الجهاز.
echo.

set /p SERVER_IP="أدخل عنوان IP للجهاز الرئيسي (مثال: 192.168.1.100): "

if not defined SERVER_IP (
    echo [خطأ] لم يتم إدخال عنوان IP الخادم.
    pause
    exit /b 1
)

echo %SERVER_IP%>"%APPDATA%\OmniSystem_Client_Server.txt"

echo.
echo [1/3] فحص الوصول إلى الخادم الرئيسي (%SERVER_IP%:3000)...
powershell -Command "$client = New-Object System.Net.Sockets.TcpClient; try { $client.Connect('%SERVER_IP%', 3000); Write-Host '[نجاح] تم الاتصال بالخادم الرئيسي بنجاح تام!' -ForegroundColor Green; $client.Close(); } catch { Write-Host '[تنبيه] لم يتم العثور على الخادم. يرجى التأكد من تشغيل start-server.bat على الجهاز الرئيسي.' -ForegroundColor Yellow; }"

echo.
echo [2/3] إنشاء اختصار على سطح المكتب لفتح النظام مباشرة...
powershell -Command "$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut([System.IO.Path]::Combine([Environment]::GetFolderPath('Desktop'), 'OmniFly Pro Client.lnk')); $s.TargetPath = 'http://%SERVER_IP%:3000/login?mode=client'; $s.Save(); Write-Host '[OK] تم إنشاء اختصار OmniFly Pro Client على سطح المكتب بنجاح.' -ForegroundColor Green"

echo.
echo [3/3] التجهيز مكتمل!
echo =======================================================
echo  تمت تهيئة هذا الجهاز الفرعي بنجاح!
echo  عند فتح النظام، سيظهر طلب انضمام لمدير النظام على الجهاز الرئيسي.
echo  بمجرد الموافقة، يمكنك تسجيل الدخول باسم المستخدم وكلمة المرور فوراً.
echo =======================================================
echo.
set /p OPEN_NOW="هل ترغب في فتح شاشة النظام الآن؟ (Y/N): "
if /i "%OPEN_NOW%"=="Y" (
    start "" "http://%SERVER_IP%:3000/login?mode=client"
)
pause
