@if "%DEBUG%" == "" @echo off
@rem Find java.exe
if not "%JAVA_HOME%" == "" goto OkJHome
set JAVA_EXE=java.exe
%JAVA_EXE% -version >NUL 2>&1
if "%ERRORLEVEL%" == "0" goto init
echo.
echo ERROR: JAVA_HOME is not set and no 'java' command could be found in your PATH.
exit /b 1

:OkJHome
set JAVA_EXE="%JAVA_HOME%/bin/java.exe"

:init
set CLASSPATH=gradle/wrapper/gradle-wrapper.jar

@rem Execute Gradle
%JAVA_EXE% -XX:MaxMetaspaceSize=256m -XX:+HeapDumpOnOutOfMemoryError -Xmx1024m -Dorg.gradle.appname=gradlew -classpath %CLASSPATH% org.gradle.wrapper.GradleWrapperMain %*

exit /b %ERRORLEVEL%
