# Presses a Windows shortcut for the windland bar.
#   notification-center   Win+N (opens the notification center; `explorer ms-actioncenter:`
#                         did nothing on this setup)
# Allowed actions are also locked down in zpack.json (privileges.shellCommands).
param([Parameter(Mandatory)][ValidateSet('notification-center')][string]$Action)

Add-Type -Namespace Windland -Name Keys -MemberDefinition @'
[DllImport("user32.dll")]
public static extern void keybd_event(byte vk, byte scan, uint flags, System.UIntPtr extra);
'@

$KEYUP = 2
$VK_LWIN = 0x5B
$VK_N = 0x4E

switch ($Action) {
  'notification-center' {
    [Windland.Keys]::keybd_event($VK_LWIN, 0, 0, [UIntPtr]::Zero)
    [Windland.Keys]::keybd_event($VK_N, 0, 0, [UIntPtr]::Zero)
    [Windland.Keys]::keybd_event($VK_N, 0, $KEYUP, [UIntPtr]::Zero)
    [Windland.Keys]::keybd_event($VK_LWIN, 0, $KEYUP, [UIntPtr]::Zero)
  }
}
