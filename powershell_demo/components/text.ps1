. "$PSScriptRoot\..\interactive-script-ps.ps1"

$ui.clear()
$ui.text("Text output methods:")
$ui.log("Plain text remains a string payload.")
$ui.info(@{ text = "Styled hashtable"; styles = @{ color = "cyan"; fontWeight = "bold" } })
$styledObject = [PSCustomObject]@{ text = "Styled PSCustomObject"; styles = @{ color = "yellow"; fontStyle = "italic" } }
$ui.success($styledObject)
$ui.warn(@("Array ", @{ text = "with a styled segment"; styles = @{ textDecoration = "underline" } }))
$ui.error(@(@{ text = "single object in an array"; styles = @{ color = "lime" } }))

# The VS Code Script UI output channel is separate from the Script UI panel.
$ui.output_append("Output channel text before clear")
$ui.output_clear()
$ui.output_append("Output channel text after clear")
