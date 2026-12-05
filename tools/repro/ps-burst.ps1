# Uses the real PowerShell client library: a burst of log calls, then normal output.
. "$PSScriptRoot\..\..\powershell_demo\interactive-script-ps.ps1"
for ($i = 1; $i -le 300; $i++) { $ui.log("message $i") }
Write-Output "plain output after the burst"
$ui.success("finished")
