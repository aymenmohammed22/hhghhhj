@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ================================================
echo   Omni System Pro ERP - نظام إدارة المخازن والمبيعات والحسابات المتكامل
echo   إعداد وتجهيز البيئة للعمل المباشر
echo ================================================
echo.

node --version >nul 2>&1
if errorlevel 1 (
    echo [خطأ] Node.js غير مثبت على جهازك!
    echo يرجى تحميله من: https://nodejs.org
    pause & exit /b 1
)
echo [OK] Node.js موجود ومتاح

echo.
echo [1/2] تثبيت التبعيات والحزم...
call npm install --no-audit
if errorlevel 1 (
    echo [تنبيه] حدث انقطاع في الاتصال أثناء التثبيت. جاري تفعيل إعدادات زيادة مهلة الاتصال وإعادة المحاولة...
    call npm config delete proxy >nul 2>&1
    call npm config delete https-proxy >nul 2>&1
    call npm config set fetch-retries 5
    call npm config set fetch-retry-mintimeout 20000
    call npm config set fetch-retry-maxtimeout 120000
    call npm config set fetch-timeout 300000
    call npm install --no-audit
    if errorlevel 1 (
        echo [خطأ] تعذر إكمال التثبيت. يرجى تشغيل ملف: fix-install.bat لإصلاح إعدادات الشبكة والكاش.
        pause & exit /b 1
    )
)

echo.
echo [2/2] بناء التطبيق والسيرفر الموحد...
call npm run build
if errorlevel 1 (
    echo [تنبيه] تعذر إكمال عملية البناء المسبق، ولكن يمكنك التشغيل المباشر عبر start.bat.
)

echo.
echo ================================================
echo   اكتمل التجهيز بنجاح! يمكنك الآن تشغيل: start.bat
echo ================================================
pause
