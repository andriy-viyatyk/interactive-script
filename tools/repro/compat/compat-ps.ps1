# Old-library check: the PowerShell file 1.0.1 (git 3a35ce8, copied to tools/repro/.compat), see README.md.
. "$PSScriptRoot\..\.compat\interactive-script-ps-1.0.1.ps1"

$ui.log("compat ps: plain log")
$ui.warn("compat ps: warn")
$progress = $ui.show_progress("compat ps: progress")
$progress.Complete("compat ps: progress done")
$answer = $ui.dialog_confirm("compat ps: confirm?")
$ui.log("compat ps: answer $answer")
$ui.success("compat ps done")
