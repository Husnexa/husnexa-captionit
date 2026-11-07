Option Explicit
Dim WshShell, fso, appDir, i, isReady, launchCmd, localAppData, profileDir

Set WshShell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")

appDir = fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = appDir

localAppData = WshShell.ExpandEnvironmentStrings("%LOCALAPPDATA%")
profileDir = localAppData & "\UrduCaptionStudio\browser-profile"

Function CheckServer()
    On Error Resume Next
    Dim req
    Set req = CreateObject("MSXML2.ServerXMLHTTP.6.0")
    req.open "GET", "http://127.0.0.1:3000/api/jobs", False
    req.setTimeouts 800, 800, 800, 1200
    req.send
    If Err.Number = 0 And req.status = 200 Then
        CheckServer = True
    Else
        CheckServer = False
    End If
    On Error GoTo 0
End Function

isReady = CheckServer()

If Not isReady Then
    If fso.FileExists(appDir & "\dist-server\server.cjs") Then
        WshShell.Run "cmd /c ""cd /d """ & appDir & """ && set NODE_ENV=production && node dist-server\server.cjs""", 0, False
    Else
        WshShell.Run "cmd /c ""cd /d """ & appDir & """ && npm run dev""", 0, False
    End If

    For i = 1 To 30
        WScript.Sleep 500
        If CheckServer() Then
            isReady = True
            Exit For
        End If
    Next
End If

launchCmd = "cmd /c start msedge --app=http://localhost:3000 --user-data-dir=""" & profileDir & """ || start chrome --app=http://localhost:3000 --user-data-dir=""" & profileDir & """ || start http://localhost:3000"
WshShell.Run launchCmd, 0, False
