# Nexa — contrôle du PC pour l'assistante (volume, luminosité, médias, applis, verrouillage).
# Lit une commande JSON par ligne sur l'entrée standard, répond une ligne JSON.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[Console]::InputEncoding = [Text.Encoding]::UTF8

Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Collections.Generic;

namespace NexaSys {
  [Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IAudioEndpointVolume {
    int f(); int g(); int h(); int i();
    int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
    int j();
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int k(); int l(); int m(); int n();
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
    int GetMute(out bool pbMute);
  }
  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDevice { int Activate(ref Guid id, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface); }
  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }

  public static class Audio {
    static IAudioEndpointVolume Vol() {
      var en = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
      IMMDevice dev; Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0, 1, out dev));
      var iid = typeof(IAudioEndpointVolume).GUID; object o;
      Marshal.ThrowExceptionForHR(dev.Activate(ref iid, 23, IntPtr.Zero, out o));
      return (IAudioEndpointVolume)o;
    }
    public static int Get() { float v; Marshal.ThrowExceptionForHR(Vol().GetMasterVolumeLevelScalar(out v)); return (int)Math.Round(v * 100); }
    public static void Set(int p) { Marshal.ThrowExceptionForHR(Vol().SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(100, p)) / 100f, Guid.Empty)); }
    public static bool Muted() { bool m; Marshal.ThrowExceptionForHR(Vol().GetMute(out m)); return m; }
    public static void Mute(bool m) { Marshal.ThrowExceptionForHR(Vol().SetMute(m, Guid.Empty)); }
  }

  public static class Keys {
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    public static void Press(byte vk) { keybd_event(vk, 0, 1, UIntPtr.Zero); keybd_event(vk, 0, 3, UIntPtr.Zero); }
    [DllImport("user32.dll")] public static extern bool LockWorkStation();
  }

  // Écrans externes : luminosité par DDC/CI
  public static class Ddc {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct PHYSICAL_MONITOR { public IntPtr h; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string d; }
    delegate bool EnumProc(IntPtr hMon, IntPtr hdc, IntPtr rect, IntPtr data);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, EnumProc cb, IntPtr data);
    [DllImport("dxva2.dll")] static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr h, out uint n);
    [DllImport("dxva2.dll")] static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr h, uint n, [Out] PHYSICAL_MONITOR[] a);
    [DllImport("dxva2.dll")] static extern bool GetMonitorBrightness(IntPtr h, out uint min, out uint cur, out uint max);
    [DllImport("dxva2.dll")] static extern bool SetMonitorBrightness(IntPtr h, uint v);
    [DllImport("dxva2.dll")] static extern bool DestroyPhysicalMonitors(uint n, PHYSICAL_MONITOR[] a);
    static List<PHYSICAL_MONITOR[]> All() {
      var list = new List<PHYSICAL_MONITOR[]>();
      EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (h, dc, r, d) => {
        uint n; if (GetNumberOfPhysicalMonitorsFromHMONITOR(h, out n) && n > 0) { var a = new PHYSICAL_MONITOR[n]; if (GetPhysicalMonitorsFromHMONITOR(h, n, a)) list.Add(a); }
        return true; }, IntPtr.Zero);
      return list;
    }
    public static int Get() {
      int res = -1;
      foreach (var a in All()) { foreach (var m in a) { uint mn, c, mx; if (res < 0 && GetMonitorBrightness(m.h, out mn, out c, out mx) && mx > mn) res = (int)((c - mn) * 100 / (mx - mn)); } DestroyPhysicalMonitors((uint)a.Length, a); }
      return res;
    }
    public static int Set(int p) {
      int done = 0;
      foreach (var a in All()) { foreach (var m in a) { uint mn, c, mx; if (GetMonitorBrightness(m.h, out mn, out c, out mx) && mx > mn && SetMonitorBrightness(m.h, (uint)(mn + (mx - mn) * p / 100))) done++; } DestroyPhysicalMonitors((uint)a.Length, a); }
      return done;
    }
  }
}
'@

function Get-Brightness {
  try { $b = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1; if ($b) { return [int]$b.CurrentBrightness } } catch {}
  return [NexaSys.Ddc]::Get()
}
function Set-Brightness([int]$p) {
  $p = [Math]::Max(0, [Math]::Min(100, $p)); $ok = $false
  try { $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop; foreach ($x in @($m)) { Invoke-CimMethod -InputObject $x -MethodName WmiSetBrightness -Arguments @{ Timeout = 1; Brightness = [byte]$p } | Out-Null; $ok = $true } } catch {}
  try { if ([NexaSys.Ddc]::Set($p) -gt 0) { $ok = $true } } catch {}
  return $ok
}
# applications connues ; sinon recherche dans le menu Démarrer
$Apps = @{
  'calculatrice' = 'calc.exe'; 'bloc-notes' = 'notepad.exe'; 'bloc notes' = 'notepad.exe'; 'explorateur' = 'explorer.exe'; 'fichiers' = 'explorer.exe'
  'parametres' = 'ms-settings:'; 'reglages' = 'ms-settings:'; 'gestionnaire des taches' = 'taskmgr.exe'; 'paint' = 'mspaint.exe'
  'terminal' = 'wt.exe'; 'invite de commandes' = 'cmd.exe'; 'horloge' = 'ms-clock:'; 'calendrier' = 'outlookcal:'; 'appareil photo' = 'microsoft.windows.camera:'
  'parametres son' = 'ms-settings:sound'; 'parametres affichage' = 'ms-settings:display'; 'wifi' = 'ms-settings:network-wifi'; 'bluetooth' = 'ms-settings:bluetooth'
}
function Find-App([string]$name) {
  $n = $name.ToLower()
  if ($Apps.ContainsKey($n)) { return $Apps[$n] }
  $dirs = @("$env:APPDATA\Microsoft\Windows\Start Menu\Programs", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs")
  $best = $null
  foreach ($d in $dirs) {
    Get-ChildItem $d -Recurse -Include *.lnk, *.url -ErrorAction SilentlyContinue | ForEach-Object {
      $b = $_.BaseName.ToLower()
      if ($b -notmatch 'uninstall|désinstall|desinstall|readme|help|aide' -and ($b -eq $n -or $b.StartsWith($n) -or $b.Contains($n))) {
        if (-not $best -or $b.Length -lt $best.BaseName.Length) { $best = $_ }
      }
    }
  }
  if ($best) { return $best.FullName }
  return $null
}

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $out = @{ ok = $true }
  try {
    $c = $line | ConvertFrom-Json
    switch ($c.cmd) {
      'volume-get' { $out.value = [NexaSys.Audio]::Get(); $out.muted = [NexaSys.Audio]::Muted() }
      'volume-set' { [NexaSys.Audio]::Mute($false); [NexaSys.Audio]::Set([int]$c.value); $out.value = [NexaSys.Audio]::Get() }
      'mute' { [NexaSys.Audio]::Mute([bool]$c.value); $out.muted = [bool]$c.value }
      'brightness-get' { $out.value = Get-Brightness }
      'brightness-set' { $out.ok = Set-Brightness ([int]$c.value); $out.value = Get-Brightness }
      'media' { $vk = @{ 'pause' = 0xB3; 'lecture' = 0xB3; 'suivant' = 0xB0; 'precedent' = 0xB1; 'stop' = 0xB2 }[[string]$c.value]; if ($vk) { [NexaSys.Keys]::Press([byte]$vk) } else { $out.ok = $false } }
      'lock' { [NexaSys.Keys]::LockWorkStation() | Out-Null }
      'app' { $t = Find-App ([string]$c.value); if ($t) { Start-Process $t; $out.target = $t } else { $out.ok = $false; $out.error = 'introuvable' } }
      # Toutes les applis du menu Démarrer (bureau, Microsoft Store, jeux Steam/Epic…) : nom + identifiant
      'apps-list' { $out.apps = @(Get-StartApps | ForEach-Object { @{ n = $_.Name; id = $_.AppID } }) }
      'app-id' { Start-Process explorer.exe -ArgumentList ('shell:AppsFolder\' + [string]$c.value); $out.target = [string]$c.value }
      'battery' { $b = Get-CimInstance Win32_Battery | Select-Object -First 1; if ($b) { $out.value = [int]$b.EstimatedChargeRemaining; $out.charging = ($b.BatteryStatus -eq 2) } else { $out.ok = $false } }
      'sleep' { Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false) | Out-Null }
      default { $out.ok = $false; $out.error = 'commande inconnue' }
    }
  } catch { $out.ok = $false; $out.error = $_.Exception.Message }
  [Console]::Out.WriteLine(($out | ConvertTo-Json -Compress -Depth 4))
  [Console]::Out.Flush()
}
