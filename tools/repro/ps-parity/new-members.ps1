# US-013 parity: clear, output_append/output_clear and styled log text in the PowerShell library.
. "$PSScriptRoot\..\..\..\powershell_demo\interactive-script-ps.ps1"

$ui.clear()
$ui.Log("plain string")
$ui.Log(@{ text = "hashtable styled"; styles = @{ color = "cyan" } })
$ui.Warn([PSCustomObject]@{ text = "pscustomobject styled"; styles = @{ fontWeight = "bold" } })
$ui.Success(@("array: ", @{ text = "green"; styles = @{ color = "lime" } }, " tail"))
$ui.Info(@("single-element array"))
$ui.output_append("to the Script UI output channel")
$ui.output_clear()
$ui.Log("new members done")
