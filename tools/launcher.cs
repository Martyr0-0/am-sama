// The desktop "A.M Sama.exe": opens the A.M Sama control room. Build it with tools\build-launcher.ps1 (npm run launcher).
using System;
using System.Diagnostics;
using System.IO;

class Launcher
{
    static void Main()
    {
        string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), "am-sama");
        var p = new ProcessStartInfo(Path.Combine(dir, @"node_modules\electron\dist\electron.exe"), "\"" + dir + "\"");
        p.WorkingDirectory = dir;
        p.UseShellExecute = false;
        Process.Start(p);
    }
}
