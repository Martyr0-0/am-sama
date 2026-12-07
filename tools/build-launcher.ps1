# Builds the desktop "A.M Sama.exe" from launcher.cs with the C# compiler that ships with Windows.
$csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$out = Join-Path ([Environment]::GetFolderPath('Desktop')) 'A.M Sama.exe'
& $csc /nologo /target:winexe "/out:$out" "/win32icon:$PSScriptRoot\..\build\icon.ico" "$PSScriptRoot\launcher.cs"
