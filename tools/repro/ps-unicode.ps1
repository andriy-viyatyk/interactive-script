# Non-ASCII text in both directions through the real PowerShell client library.
# (string built from char codes so the test does not depend on how the .ps1 file itself is decoded)
. "$PSScriptRoot\..\..\powershell_demo\interactive-script-ps.ps1"
$s = -join ([char[]](1055,1088,1080,1074,1110,1090,32,99,97,102,233))   # "Привіт café"
$ui.log("PS sends: $s")
$r = $ui.dialog_textInput("Type something")
$codes = ($r.result.ToCharArray() | ForEach-Object { [int]$_ }) -join ","
$ui.log("PS received char codes: $codes")
