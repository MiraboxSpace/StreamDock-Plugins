# Long-lived worker for the Windows audio features.
#
# Micup keeps the chosen input and output device in its own local storage, with no API and no
# shortcut to change it, so a plugin cannot switch devices inside the app. What it can do is
# switch the Windows default device, which Micup follows while its own setting is "Default".
#
# Devices are enumerated with the documented MMDevice API. Setting the default uses
# IPolicyConfig, an interface Windows ships but does not document; it is what every
# "switch default device" tool uses, and it needs no elevation.
#
# The per-application volume uses ISimpleAudioVolume on the audio session of the app's process,
# which is fully documented.
#
# The build embeds this script in bin/plugin.js and starts it with powershell.exe
# -EncodedCommand, so no script file is ever read from disk at runtime.
#
# Protocol (one JSON request per line on stdin, one JSON response per line on stdout):
#   {"id":1,"command":"list","flow":"output"}            -> {"id":1,"ok":true,"devices":[...]}
#   {"id":2,"command":"setDefault","deviceId":"...","role":"default|communications|both"}
#   {"id":3,"command":"getVolume","process":"Micup"}     -> {"id":3,"ok":true,"volume":0.42,"muted":false}
#   {"id":4,"command":"setVolume","process":"Micup","volume":0.5}
#   {"id":5,"command":"adjustVolume","process":"Micup","delta":0.1}
#   {"id":6,"command":"toggleMute","process":"Micup"}

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

Add-Type -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace WinAudio {

    public enum EDataFlow { eRender = 0, eCapture = 1, eAll = 2 }
    public enum ERole { eConsole = 0, eMultimedia = 1, eCommunications = 2 }

    [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator {
        int EnumAudioEndpoints(EDataFlow dataFlow, int stateMask, out IMMDeviceCollection devices);
        int GetDefaultAudioEndpoint(EDataFlow dataFlow, ERole role, out IMMDevice device);
        int GetDevice(string id, out IMMDevice device);
        int RegisterEndpointNotificationCallback(IntPtr client);
        int UnregisterEndpointNotificationCallback(IntPtr client);
    }

    [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceCollection {
        int GetCount(out int count);
        int Item(int index, out IMMDevice device);
    }

    [Guid("D666063F-1587-4E43-81F1-B948E807363F"), ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice {
        int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
        int OpenPropertyStore(int access, out IPropertyStore properties);
        int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        int GetState(out int state);
    }

    [Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore {
        int GetCount(out int count);
        int GetAt(int index, out PROPERTYKEY key);
        int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);
        int SetValue(ref PROPERTYKEY key, ref PROPVARIANT value);
        int Commit();
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct PROPERTYKEY { public Guid fmtid; public int pid; }

    [StructLayout(LayoutKind.Explicit)]
    public struct PROPVARIANT {
        [FieldOffset(0)] public short vt;
        [FieldOffset(8)] public IntPtr pointerValue;
        public string AsString() { return vt == 31 ? Marshal.PtrToStringUni(pointerValue) : null; }
    }

    // Undocumented but stable interface behind "set this device as default".
    [Guid("F8679F50-850A-41CF-9C72-430F290290C8"), ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPolicyConfig {
        int GetMixFormat(string id, IntPtr format);
        int GetDeviceFormat(string id, bool isDefault, IntPtr format);
        int ResetDeviceFormat(string id);
        int SetDeviceFormat(string id, IntPtr endpointFormat, IntPtr mixFormat);
        int GetProcessingPeriod(string id, bool isDefault, IntPtr defaultPeriod, IntPtr minimumPeriod);
        int SetProcessingPeriod(string id, IntPtr period);
        int GetShareMode(string id, IntPtr mode);
        int SetShareMode(string id, IntPtr mode);
        int GetPropertyValue(string id, bool store, ref PROPERTYKEY key, out PROPVARIANT value);
        int SetPropertyValue(string id, bool store, ref PROPERTYKEY key, ref PROPVARIANT value);
        int SetDefaultEndpoint(string id, ERole role);
        int SetEndpointVisibility(string id, bool visible);
    }

    // CPolicyConfigClient. The older BB420FC0 (Vista) CLSID is not registered on Windows 10/11.
    [Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9"), ComImport]
    class PolicyConfigClient { }

    [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E"), ComImport]
    class MMDeviceEnumeratorClient { }

    [Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionManager2 {
        int NotImpl1(); int NotImpl2();
        int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
        int RegisterSessionNotification(IntPtr notification);
        int UnregisterSessionNotification(IntPtr notification);
        int RegisterDuckNotification(string sessionId, IntPtr duckNotification);
        int UnregisterDuckNotification(IntPtr duckNotification);
    }

    [Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionEnumerator {
        int GetCount(out int count);
        int GetSession(int index, out IAudioSessionControl2 session);
    }

    // The vtable order matters: IAudioSessionControl contributes exactly nine methods before
    // the IAudioSessionControl2 ones. An extra placeholder here shifts GetProcessId and it
    // silently reads the wrong slot.
    [Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioSessionControl2 {
        int GetState(out int state);
        int GetDisplayName([MarshalAs(UnmanagedType.LPWStr)] out string name);
        int SetDisplayName(string value, ref Guid eventContext);
        int GetIconPath([MarshalAs(UnmanagedType.LPWStr)] out string path);
        int SetIconPath(string value, ref Guid eventContext);
        int GetGroupingParam(out Guid grouping);
        int SetGroupingParam(ref Guid grouping, ref Guid eventContext);
        int RegisterAudioSessionNotification(IntPtr notification);
        int UnregisterAudioSessionNotification(IntPtr notification);
        int GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        int GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string id);
        int GetProcessId(out int pid);
        int IsSystemSoundsSession();
        int SetDuckingPreference(bool optOut);
    }

    [Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface ISimpleAudioVolume {
        int SetMasterVolume(float level, ref Guid eventContext);
        int GetMasterVolume(out float level);
        int SetMute(bool mute, ref Guid eventContext);
        int GetMute(out bool mute);
    }

    public class Device {
        public string Id; public string Name;
        public bool IsDefault;        // the "Default Device" in Windows (console/multimedia)
        public bool IsDefaultComms;   // the separate "Default Communication Device"
    }

    public static class Audio {
        static readonly PROPERTYKEY FriendlyName =
            new PROPERTYKEY { fmtid = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), pid = 14 };

        static IMMDeviceEnumerator Enumerator() {
            return (IMMDeviceEnumerator)(new MMDeviceEnumeratorClient());
        }

        static string NameOf(IMMDevice device) {
            IPropertyStore store;
            device.OpenPropertyStore(0, out store);
            var key = FriendlyName;
            PROPVARIANT value;
            store.GetValue(ref key, out value);
            return value.AsString() ?? "(unnamed)";
        }

        static string DefaultIdFor(IMMDeviceEnumerator enumerator, EDataFlow flow, ERole role) {
            try {
                IMMDevice current;
                if (enumerator.GetDefaultAudioEndpoint(flow, role, out current) != 0) return null;
                string id;
                current.GetId(out id);
                return id;
            } catch { return null; }
        }

        public static List<Device> List(bool capture) {
            var enumerator = Enumerator();
            var flow = capture ? EDataFlow.eCapture : EDataFlow.eRender;
            string defaultId = DefaultIdFor(enumerator, flow, ERole.eConsole);
            string commsId = DefaultIdFor(enumerator, flow, ERole.eCommunications);

            IMMDeviceCollection collection;
            enumerator.EnumAudioEndpoints(flow, 1 /* DEVICE_STATE_ACTIVE */, out collection);
            int count;
            collection.GetCount(out count);

            var devices = new List<Device>();
            for (int i = 0; i < count; i++) {
                IMMDevice device;
                collection.Item(i, out device);
                string id;
                device.GetId(out id);
                devices.Add(new Device {
                    Id = id, Name = NameOf(device),
                    IsDefault = id == defaultId, IsDefaultComms = id == commsId
                });
            }
            return devices;
        }

        // Windows keeps two separate defaults. "default" is the ordinary one (console and
        // multimedia share it in the sound panel); "communications" is the one calls use.
        public static void SetDefault(string deviceId, string which) {
            var policy = (IPolicyConfig)(new PolicyConfigClient());
            var roles = new List<ERole>();
            if (which == "communications" || which == "both") roles.Add(ERole.eCommunications);
            if (which != "communications") { roles.Add(ERole.eConsole); roles.Add(ERole.eMultimedia); }

            foreach (ERole role in roles) {
                int hr = policy.SetDefaultEndpoint(deviceId, role);
                if (hr != 0) Marshal.ThrowExceptionForHR(hr);
            }
        }

        // The app may be playing on a device that is not the default one, and an Electron app
        // owns several processes, so every active output device is searched for any of its PIDs.
        static ISimpleAudioVolume SessionOf(string processName) {
            var wanted = new List<int>();
            foreach (var process in System.Diagnostics.Process.GetProcessesByName(processName)) wanted.Add(process.Id);
            if (wanted.Count == 0) throw new Exception(processName + " is not running");

            var enumerator = Enumerator();
            IMMDeviceCollection outputs;
            enumerator.EnumAudioEndpoints(EDataFlow.eRender, 1 /* DEVICE_STATE_ACTIVE */, out outputs);
            int deviceCount;
            outputs.GetCount(out deviceCount);

            for (int d = 0; d < deviceCount; d++) {
                IMMDevice device;
                outputs.Item(d, out device);

                var iid = typeof(IAudioSessionManager2).GUID;
                object raw;
                if (device.Activate(ref iid, 1 /* CLSCTX_INPROC_SERVER */, IntPtr.Zero, out raw) != 0) continue;
                var manager = (IAudioSessionManager2)raw;

                IAudioSessionEnumerator sessions;
                if (manager.GetSessionEnumerator(out sessions) != 0) continue;
                int count;
                sessions.GetCount(out count);

                for (int i = 0; i < count; i++) {
                    IAudioSessionControl2 session;
                    sessions.GetSession(i, out session);
                    int pid;
                    session.GetProcessId(out pid);
                    if (wanted.Contains(pid)) return (ISimpleAudioVolume)session;
                }
            }
            return null;
        }

        public static float GetVolume(string processName, out bool muted) {
            var volume = SessionOf(processName);
            if (volume == null) throw new Exception(processName + " has no audio session yet (it must play sound once)");
            float level;
            volume.GetMasterVolume(out level);
            volume.GetMute(out muted);
            return level;
        }

        public static void SetVolume(string processName, float level) {
            var volume = SessionOf(processName);
            if (volume == null) throw new Exception(processName + " has no audio session yet (it must play sound once)");
            if (level < 0f) level = 0f;
            if (level > 1f) level = 1f;
            var context = Guid.Empty;
            volume.SetMasterVolume(level, ref context);
        }

        public static bool ToggleMute(string processName) {
            var volume = SessionOf(processName);
            if (volume == null) throw new Exception(processName + " has no audio session yet (it must play sound once)");
            bool muted;
            volume.GetMute(out muted);
            var context = Guid.Empty;
            volume.SetMute(!muted, ref context);
            return !muted;
        }
    }
}
"@

function Write-Response($payload) {
    [Console]::Out.WriteLine(($payload | ConvertTo-Json -Compress -Depth 5))
    [Console]::Out.Flush()
}

[Console]::Out.WriteLine('{"ready":true}')
[Console]::Out.Flush()

while ($null -ne ($line = [Console]::In.ReadLine())) {
    $text = $line.Trim()
    if ($text -eq '') { continue }

    $id = $null
    try {
        $request = $text | ConvertFrom-Json
        $id = $request.id
        switch ($request.command) {
            'list' {
                $devices = [WinAudio.Audio]::List($request.flow -eq 'input')
                $list = @($devices | ForEach-Object {
                    @{ id = $_.Id; name = $_.Name; isDefault = $_.IsDefault; isDefaultComms = $_.IsDefaultComms }
                })
                Write-Response @{ id = $id; ok = $true; devices = $list }
            }
            'setDefault' {
                $which = if ($request.role) { [string]$request.role } else { 'default' }
                [WinAudio.Audio]::SetDefault($request.deviceId, $which)
                Write-Response @{ id = $id; ok = $true }
            }
            'getVolume' {
                $muted = $false
                $level = [WinAudio.Audio]::GetVolume($request.process, [ref]$muted)
                Write-Response @{ id = $id; ok = $true; volume = [math]::Round($level, 4); muted = $muted }
            }
            'setVolume' {
                [WinAudio.Audio]::SetVolume($request.process, [float]$request.volume)
                Write-Response @{ id = $id; ok = $true }
            }
            'adjustVolume' {
                $muted = $false
                $level = [WinAudio.Audio]::GetVolume($request.process, [ref]$muted)
                $next = $level + [float]$request.delta
                [WinAudio.Audio]::SetVolume($request.process, $next)
                Write-Response @{ id = $id; ok = $true; volume = [math]::Round([math]::Max(0, [math]::Min(1, $next)), 4) }
            }
            'toggleMute' {
                $now = [WinAudio.Audio]::ToggleMute($request.process)
                Write-Response @{ id = $id; ok = $true; muted = $now }
            }
            default { Write-Response @{ id = $id; ok = $false; error = "unknown command: $($request.command)" } }
        }
    } catch {
        Write-Response @{ id = $id; ok = $false; error = ($_.Exception.Message -replace '[\r\n]+', ' ') }
    }
}
