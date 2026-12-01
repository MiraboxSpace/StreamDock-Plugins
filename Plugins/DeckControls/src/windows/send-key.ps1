# Long-lived worker that presses Micup's global keyboard shortcuts.
#
# Micup has no local RPC, and its voice state belongs to the Gateway session that owns it,
# so the only way to toggle the running client's own mute is the global shortcut it registers.
# Keys are sent with SendInput (user32.dll), the documented Windows input API.
#
# The build embeds this script in bin/plugin.js and starts it with powershell.exe
# -EncodedCommand, so no script file is ever read from disk at runtime.
#
# Protocol (one command per line on stdin, one response per line on stdout):
#   key <combo>   e.g. "key ctrl+shift+m"      -> "ok" | "error:<message>"
#   open <url>    e.g. "open micup://-/..."    -> "ok" | "error:<message>"

$ErrorActionPreference = 'Stop'
# Progress records would otherwise be written to stderr as CLIXML.
$ProgressPreference = 'SilentlyContinue'

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class KeySender {
    [StructLayout(LayoutKind.Sequential)]
    public struct KEYBDINPUT {
        public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }

    // MOUSEINPUT is the largest member of the union. Without it sizeof(INPUT) is wrong and SendInput returns 0.
    [StructLayout(LayoutKind.Sequential)]
    public struct MOUSEINPUT {
        public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo;
    }

    [StructLayout(LayoutKind.Explicit)]
    public struct INPUT {
        [FieldOffset(0)] public uint type;
        [FieldOffset(8)] public KEYBDINPUT ki;
        [FieldOffset(8)] public MOUSEINPUT mi;
    }

    [DllImport("user32.dll", SetLastError = true)]
    static extern uint SendInput(uint nInputs, [MarshalAs(UnmanagedType.LPArray)] INPUT[] pInputs, int cbSize);

    const uint INPUT_KEYBOARD = 1;
    const uint KEYEVENTF_KEYUP = 0x0002;

    static INPUT Key(ushort vk, bool up) {
        var input = new INPUT();
        input.type = INPUT_KEYBOARD;
        input.ki.wVk = vk;
        input.ki.dwFlags = up ? KEYEVENTF_KEYUP : 0;
        return input;
    }

    // Holds the modifiers, taps the key, then releases everything in reverse order.
    public static uint Send(ushort[] modifiers, ushort key) {
        var inputs = new List<INPUT>();
        foreach (var modifier in modifiers) inputs.Add(Key(modifier, false));
        inputs.Add(Key(key, false));
        inputs.Add(Key(key, true));
        for (int i = modifiers.Length - 1; i >= 0; i--) inputs.Add(Key(modifiers[i], true));
        var array = inputs.ToArray();
        return SendInput((uint)array.Length, array, Marshal.SizeOf(typeof(INPUT)));
    }
}
"@

# PowerShell variable names are case-insensitive, so this must not collide with $held below.
$VirtualKeys = @{ 'ctrl' = 0x11; 'control' = 0x11; 'shift' = 0x10; 'alt' = 0x12; 'win' = 0x5B; 'meta' = 0x5B }

function Send-Combo([string]$Combo) {
    $held = @()
    $key = 0
    foreach ($part in ($Combo.ToLower() -split '\+')) {
        $part = $part.Trim()
        if ($part -eq '') { continue }
        if ($VirtualKeys.ContainsKey($part)) {
            $held += [uint16]$VirtualKeys[$part]
        } elseif ($part -match '^f([1-9]|1[0-9]|2[0-4])$') {
            $key = [uint16](0x70 + [int]$Matches[1] - 1)
        } elseif ($part.Length -eq 1 -and $part -match '^[a-z0-9]$') {
            $key = [uint16][char]$part.ToUpper()
        } else {
            throw "unsupported key: $part"
        }
    }
    if ($key -eq 0) { throw "no main key in combo: $Combo" }

    $sent = [KeySender]::Send([uint16[]]$held, [uint16]$key)
    if ($sent -eq 0) { throw "SendInput was blocked (sent 0 events)" }
}

[Console]::Out.WriteLine('ready')
[Console]::Out.Flush()

while ($null -ne ($line = [Console]::In.ReadLine())) {
    $command = $line.Trim()
    if ($command -eq '') { continue }
    try {
        if ($command.StartsWith('open ')) {
            # Only the app's own deep links; never an arbitrary web address.
            $target = $command.Substring(5).Trim()
            if ($target -notmatch '^[a-z][a-z0-9+.-]*://') { throw "not a url: $target" }
            Start-Process $target
        } elseif ($command.StartsWith('key ')) {
            Send-Combo $command.Substring(4).Trim()
        } else {
            Send-Combo $command
        }
        $response = 'ok'
    } catch {
        $response = 'error:' + ($_.Exception.Message -replace '[\r\n]+', ' ')
    }
    [Console]::Out.WriteLine($response)
    [Console]::Out.Flush()
}
