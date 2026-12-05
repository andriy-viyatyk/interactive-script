# interactive_script_ps.ps1

<#
.SYNOPSIS
    PowerShell client library for the Interactive Script Visual Studio Code extension.

.DESCRIPTION
    This PowerShell script provides a set of functions and a 'Ui' object to enable
    communication between PowerShell scripts and the "Interactive Script" Visual Studio Code extension.
    It allows PowerShell scripts to interact with the extension's UI components,
    such as displaying logs, confirmations, grids, text, and progress bars.

    Designed to be used in conjunction with the [Interactive Script](https://marketplace.visualstudio.com/items?itemName=andriy-viyatyk.interactive-script)
    extension for Visual Studio Code.

.LINK
    For detailed documentation, examples, and usage instructions, please visit the
    [project repository](https://github.com/andriy-viyatyk/interactive-script).

.NOTES
    Author: Andriy Viyatyk
    Version: 1.0.1
    Date: August 19, 2025
    License: ISC
#>

# The $ui methods are generated from the $uiRows table at the end of this file; keep the file self-contained so
# scripts can dot-source a copied copy (Windows PowerShell 5.1 and PowerShell 7).

# Keep the protocol value aligned with shared/protocol.ts. These initialize once per dot-sourced library instance.
$script:PROTOCOL_VERSION = 2
$script:LIBRARY_VERSION = '1.0.1'
$script:HelloSent = $false

$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)

function New-Guid { [guid]::NewGuid().ToString() }

function New-ViewMessage {
    param(
        [Parameter(Mandatory=$true)][string]$Command,
        [object]$Data = $null,
        [string]$CommandId = (New-Guid),
        [bool]$IsEvent = $false
    )
    return [PSCustomObject]@{ command = $Command; commandId = $CommandId; data = $Data; isEvent = $IsEvent }
}

function Write-UiCommandRaw {
    param([Parameter(Mandatory=$true)][object]$Message)
    $payload = ConvertTo-Json -InputObject $Message -Compress -Depth 10
    Write-Host "[>-command-<] $payload"
}

function Write-UiCommand {
    param([Parameter(Mandatory=$true)][object]$Message)
    if (-not $script:HelloSent) {
        $script:HelloSent = $true
        $helloData = [PSCustomObject]@{
            protocol = $script:PROTOCOL_VERSION
            library = 'powershell'
            version = $script:LIBRARY_VERSION
        }
        Write-UiCommandRaw (New-ViewMessage -Command 'hello' -Data $helloData)
    }
    Write-UiCommandRaw $Message
}

function Wait-ForResponse {
    param([Parameter(Mandatory=$true)][string]$CommandId, [Parameter(Mandatory=$true)][string]$ExpectedCommand)
    while ($true) {
        $inputLine = [Console]::In.ReadLine()
        if ($inputLine.StartsWith("[>-command-<]")) {
            try {
                $reply = ConvertFrom-Json $inputLine.Substring("[>-command-<]".Length).Trim()
                if ($reply.commandId -eq $CommandId -and $reply.command -eq $ExpectedCommand) { return $reply.data }
            } catch { Write-Error "Failed to parse JSON response from stdin: $($_.Exception.Message)" }
        }
    }
}

function New-ProgressObject {
    param([string]$InitialLabel = '', [int]$InitialMax = $null, [int]$InitialValue = $null, [bool]$InitialCompleted = $false)
    $progressObject = New-Object -TypeName PSObject
    $selfRef = $progressObject
    [void](Add-Member -InputObject $progressObject -MemberType NoteProperty -Name '_commandId' -Value (New-Guid))
    [void](Add-Member -InputObject $progressObject -MemberType NoteProperty -Name '_commandType' -Value 'output.progress')
    [void](Add-Member -InputObject $progressObject -MemberType NoteProperty -Name '_progressData' -Value ([PSCustomObject]@{
        label = $InitialLabel; max = $InitialMax; value = $InitialValue; completed = $InitialCompleted
    }))
    [void](Add-Member -InputObject $progressObject -MemberType ScriptMethod -Name '_SendUpdate' -Value {
        $message = New-ViewMessage -Command $selfRef._commandType -Data $selfRef._progressData -CommandId $selfRef._commandId
        Write-UiCommand $message
    }.GetNewClosure())
    [void](Add-Member -InputObject $progressObject -MemberType ScriptMethod -Name 'GetLabel' -Value { return $selfRef._progressData.label }.GetNewClosure())
    [void](Add-Member -InputObject $progressObject -MemberType ScriptMethod -Name 'GetMax' -Value { return $selfRef._progressData.max }.GetNewClosure())
    [void](Add-Member -InputObject $progressObject -MemberType ScriptMethod -Name 'GetValue' -Value { return $selfRef._progressData.value }.GetNewClosure())
    [void](Add-Member -InputObject $progressObject -MemberType ScriptMethod -Name 'IsCompleted' -Value { return $selfRef._progressData.completed }.GetNewClosure())
    [void](Add-Member -InputObject $progressObject -MemberType ScriptMethod -Name 'UpdateLabel' -Value { param([string]$newLabel) $selfRef._progressData.label = $newLabel; [void]$selfRef._SendUpdate() }.GetNewClosure())
    [void](Add-Member -InputObject $progressObject -MemberType ScriptMethod -Name 'UpdateMax' -Value { param([int]$newMax) $selfRef._progressData.max = $newMax; [void]$selfRef._SendUpdate() }.GetNewClosure())
    [void](Add-Member -InputObject $progressObject -MemberType ScriptMethod -Name 'UpdateValue' -Value { param([int]$newValue) $selfRef._progressData.value = $newValue; [void]$selfRef._SendUpdate() }.GetNewClosure())
    [void](Add-Member -InputObject $progressObject -MemberType ScriptMethod -Name 'Complete' -Value { param([string]$completeLabel = $null) $selfRef._progressData.completed = $true; if ($completeLabel) { $selfRef._progressData.label = $completeLabel }; [void]$selfRef._SendUpdate() }.GetNewClosure())
    [void](Add-Member -InputObject $progressObject -MemberType ScriptMethod -Name 'ToString' -Value { return '' } -Force)
    [void]$selfRef._SendUpdate()
    return $progressObject
}

function Add-UiDataProperty {
    param([object]$Target, [string]$Name, [object]$Value)
    [void](Add-Member -InputObject $Target -MemberType NoteProperty -Name $Name -Value $Value -Force)
}

function Build-UiData {
    param([hashtable]$Row, [hashtable]$A)
    $data = $null
    switch ($Row.Data) {
        'Raw' {
            $data = $A.Message
            if ($Row.Log) {
                if ($A.Message -is [string]) { $data = $A.Message }
                elseif ($A.Message -is [System.Collections.IDictionary] -or $A.Message -is [System.Management.Automation.PSCustomObject]) { $data = @($A.Message) }
            }
        }
        'None' { $data = $null }
        'Message' {
            $data = [PSCustomObject]@{ message = $A.Message }
            if ($A.Title) { Add-UiDataProperty $data 'title' $A.Title }
            if ($A.Buttons -and $A.Buttons.Count -gt 0) { Add-UiDataProperty $data 'buttons' $A.Buttons }
        }
        'SelectRecord' {
            $data = [PSCustomObject]@{ records = $A.Records; multiple = $A.Multiple }
            if (-not [string]::IsNullOrEmpty($A.Title)) { Add-UiDataProperty $data 'title' $A.Title }
            if ($A.Buttons -and $A.Buttons.Count -gt 0) { Add-UiDataProperty $data 'buttons' $A.Buttons }
        }
        'Buttons' {
            $data = [PSCustomObject]@{ buttons = $A.Buttons }
            if ($A.BodyStyles) { Add-UiDataProperty $data 'bodyStyles' $A.BodyStyles }
        }
        'Checkboxes' {
            $items = @($A.Items | ForEach-Object { [PSCustomObject]@{ label = $_ } })
            $data = [PSCustomObject]@{ title = $A.Title; items = $items }
            if ($A.Buttons -and $A.Buttons.Count -gt 0) { Add-UiDataProperty $data 'buttons' $A.Buttons }
            if ($A.BodyStyles) { Add-UiDataProperty $data 'bodyStyles' $A.BodyStyles }
        }
        'Radioboxes' {
            $data = [PSCustomObject]@{ title = $A.Title; items = $A.Items }
            if ($A.Buttons -and $A.Buttons.Count -gt 0) { Add-UiDataProperty $data 'buttons' $A.Buttons }
            if ($A.BodyStyles) { Add-UiDataProperty $data 'bodyStyles' $A.BodyStyles }
        }
        'TextInput' {
            $data = [PSCustomObject]@{ title = $A.Title }
            if ($A.Buttons -and $A.Buttons.Count -gt 0) { Add-UiDataProperty $data 'buttons' $A.Buttons }
            if ($A.InitialText) { Add-UiDataProperty $data 'result' $A.InitialText }
        }
        'DateInput' {
            $data = [PSCustomObject]@{ title = $A.Title }
            if ($A.Buttons -and $A.Buttons.Count -gt 0) { Add-UiDataProperty $data 'buttons' $A.Buttons }
            $date = $null
            if ($A.InitialDate -is [string] -and -not [string]::IsNullOrEmpty($A.InitialDate)) {
                try { $date = [datetime]::Parse($A.InitialDate, $null, [System.Globalization.DateTimeStyles]::AdjustToUniversal) }
                catch { Write-Warning "Could not parse '$($A.InitialDate)' as an initial date: $($_.Exception.Message)" }
            } elseif ($A.InitialDate -is [datetime]) { $date = $A.InitialDate }
            if ($date) { Add-UiDataProperty $data 'result' $date.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ') }
        }
        'GridInput' { $data = $A.Data }
        'Grid' {
            $data = [PSCustomObject]@{ data = $A.Data }
            if (-not [string]::IsNullOrEmpty($A.Title)) { Add-UiDataProperty $data 'title' $A.Title }
        }
        'Text' { $data = [PSCustomObject]@{ title = $A.Title; text = $A.Text } }
        'WindowText' {
            $data = [PSCustomObject]@{ text = $A.Text }
            if (-not [string]::IsNullOrEmpty($A.Language)) { Add-UiDataProperty $data 'language' $A.Language }
        }
        'File' {
            $data = [PSCustomObject]@{}
            if ($A.CanSelectMany) { Add-UiDataProperty $data 'canSelectMany' $true }
            if ($A.Filters -and $A.Filters.Count -gt 0) { Add-UiDataProperty $data 'filters' $A.Filters }
            if ($A.Label) { Add-UiDataProperty $data 'label' $A.Label }
            if ($A.Buttons -and $A.Buttons.Count -gt 0) { Add-UiDataProperty $data 'buttons' $A.Buttons }
        }
        'InlineSelect' {
            $data = [PSCustomObject]@{ label = $A.Label; options = $A.Options }
            if (-not [string]::IsNullOrEmpty($A.LabelKey)) { Add-UiDataProperty $data 'labelKey' $A.LabelKey }
            if ($A.Buttons -and $A.Buttons.Count -gt 0) { Add-UiDataProperty $data 'buttons' $A.Buttons }
        }
    }
    if ($null -eq $data) { return $null }
    if ($data -is [array]) { return ,$data }
    return $data
}

function Invoke-UiTableRow {
    param([hashtable]$Row, [hashtable]$Arguments)
    if ($Row.Data -eq 'Progress') { return (New-ProgressObject -InitialLabel $Arguments.Label -InitialMax $Arguments.Max -InitialValue $Arguments.Value) }
    $data = Build-UiData $Row $Arguments
    $message = New-ViewMessage -Command $Row.Command -Data $data -IsEvent $false
    Write-UiCommand $message
    if (-not $Row.Reply) { return $null }
    $response = Wait-ForResponse -CommandId $message.commandId -ExpectedCommand $Row.Command
    # 'Date' on the left: with a boolean on the left, PowerShell would convert 'Date' to $true.
    if ('Date' -eq $Row.Reply -and $response) {
        if ($response.result -is [datetime]) {
            try { if ($response.result.Kind -eq [System.DateTimeKind]::Utc) { $response.result = $response.result.ToLocalTime() } }
            catch { Write-Warning "Failed to convert date response: $($_.Exception.Message)" }
        } elseif ($response.result -is [string] -and -not [string]::IsNullOrEmpty($response.result)) {
            try { $response.result = [datetime]::Parse($response.result, $null, [System.Globalization.DateTimeStyles]::RoundtripKind).ToLocalTime() }
            catch { Write-Warning "Failed to parse date response '$($response.result)': $($_.Exception.Message)" }
        }
    }
    return $response
}

function Add-UiTableMethod {
    param([object]$Target, [hashtable]$Row)
    $localRow = $Row
    # Read each parameter directly: Get-Variable -ValueOnly returns pipeline-wrapped values, and Windows PowerShell
    # 5.1 then serializes a wrapped array as {"value":[...],"Count":n}.
    $nameList = @($Row.Names | ForEach-Object { "`$arguments['$_'] = `$$_" }) -join "`n"
    $source = "param($($Row.Signature))`n`$arguments = @{}`n$nameList`nreturn (Invoke-UiTableRow -Row `$localRow -Arguments `$arguments)"
    $method = [scriptblock]::Create($source).GetNewClosure()
    [void](Add-Member -InputObject $Target -MemberType ScriptMethod -Name $Row.Path -Value $method)
}

$script:Ui = New-Object -TypeName PSObject
$uiRows = @(
    @{ Path='Log'; Command='log.log'; Signature='[Parameter(Mandatory=$true)][object]$Message'; Names=@('Message'); Data='Raw'; Reply=$false; Log=$true },
    @{ Path='Text'; Command='log.text'; Signature='[Parameter(Mandatory=$true)][object]$Message'; Names=@('Message'); Data='Raw'; Reply=$false; Log=$true },
    @{ Path='Info'; Command='log.info'; Signature='[Parameter(Mandatory=$true)][object]$Message'; Names=@('Message'); Data='Raw'; Reply=$false; Log=$true },
    @{ Path='Warn'; Command='log.warn'; Signature='[Parameter(Mandatory=$true)][object]$Message'; Names=@('Message'); Data='Raw'; Reply=$false; Log=$true },
    @{ Path='Error'; Command='log.error'; Signature='[Parameter(Mandatory=$true)][object]$Message'; Names=@('Message'); Data='Raw'; Reply=$false; Log=$true },
    @{ Path='Success'; Command='log.success'; Signature='[Parameter(Mandatory=$true)][object]$Message'; Names=@('Message'); Data='Raw'; Reply=$false; Log=$true },
    @{ Path='clear'; Command='clear'; Signature=''; Names=@(); Data='None'; Reply=$false },
    @{ Path='output_append'; Command='output'; Signature='[Parameter(Mandatory=$true)][string]$Message'; Names=@('Message'); Data='Raw'; Reply=$false },
    @{ Path='output_clear'; Command='output.clear'; Signature=''; Names=@(); Data='None'; Reply=$false },
    @{ Path='dialog_confirm'; Command='input.confirm'; Signature='[Parameter(Mandatory=$true)][string]$Message, [string]$Title=$null, [string[]]$Buttons=$null'; Names=@('Message','Title','Buttons'); Data='Message'; Reply=$true },
    @{ Path='dialog_select_record'; Command='input.selectRecord'; Signature='[Parameter(Mandatory=$true)][string]$Title, [Parameter(Mandatory=$true)][array]$Records, [bool]$Multiple=$false, [string[]]$Buttons=$null'; Names=@('Title','Records','Multiple','Buttons'); Data='SelectRecord'; Reply=$true },
    @{ Path='dialog_buttons'; Command='input.buttons'; Signature='[Parameter(Mandatory=$true)][string[]]$Buttons, [object]$BodyStyles=$null'; Names=@('Buttons','BodyStyles'); Data='Buttons'; Reply=$true },
    @{ Path='dialog_checkboxes'; Command='input.checkboxes'; Signature='[Parameter(Mandatory=$true)][string]$Title, [Parameter(Mandatory=$true)][string[]]$Items, [string[]]$Buttons=$null, [object]$BodyStyles=$null'; Names=@('Title','Items','Buttons','BodyStyles'); Data='Checkboxes'; Reply=$true },
    @{ Path='dialog_radioboxes'; Command='input.radioboxes'; Signature='[Parameter(Mandatory=$true)][string]$Title, [Parameter(Mandatory=$true)][string[]]$Items, [string[]]$Buttons=$null, [object]$BodyStyles=$null'; Names=@('Title','Items','Buttons','BodyStyles'); Data='Radioboxes'; Reply=$true },
    @{ Path='dialog_textInput'; Command='input.text'; Signature='[Parameter(Mandatory=$true)][string]$Title, [string[]]$Buttons=$null, [string]$InitialText=$null'; Names=@('Title','Buttons','InitialText'); Data='TextInput'; Reply=$true },
    @{ Path='dialog_dateInput'; Command='input.date'; Signature='[Parameter(Mandatory=$true)][string]$Title, [string[]]$Buttons=$null, [object]$InitialDate=$null'; Names=@('Title','Buttons','InitialDate'); Data='DateInput'; Reply='Date' },
    @{ Path='dialog_gridInput'; Command='input.grid'; Signature='[Parameter(Mandatory=$true)][hashtable]$Data'; Names=@('Data'); Data='GridInput'; Reply=$true },
    @{ Path='inline_confirm'; Command='inline.confirm'; Signature='[Parameter(Mandatory=$true)][string]$Message, [string[]]$Buttons=$null'; Names=@('Message','Buttons'); Data='Message'; Reply=$true },
    @{ Path='inline_dateInput'; Command='inline.date'; Signature='[Parameter(Mandatory=$true)][string]$Title, [string[]]$Buttons=$null, [object]$InitialDate=$null'; Names=@('Title','Buttons','InitialDate'); Data='DateInput'; Reply='Date' },
    @{ Path='inline_textInput'; Command='inline.text'; Signature='[Parameter(Mandatory=$true)][string]$Title, [string[]]$Buttons=$null, [string]$InitialText=$null'; Names=@('Title','Buttons','InitialText'); Data='TextInput'; Reply=$true },
    @{ Path='inline_select'; Command='inline.select'; Signature='[Parameter(Mandatory=$true)][string]$Label, [Parameter(Mandatory=$true)][array]$Options, [string]$LabelKey=$null, [string[]]$Buttons=$null'; Names=@('Label','Options','LabelKey','Buttons'); Data='InlineSelect'; Reply=$true },
    @{ Path='show_grid'; Command='output.grid'; Signature='[string]$Title=$null, [Parameter(Mandatory=$true)][array]$Data'; Names=@('Title','Data'); Data='Grid'; Reply=$false },
    @{ Path='show_text'; Command='output.text'; Signature='[Parameter(Mandatory=$true)][string]$Title, [Parameter(Mandatory=$true)][string]$Text'; Names=@('Title','Text'); Data='Text'; Reply=$false },
    @{ Path='show_progress'; Command='output.progress'; Signature='[Parameter(Mandatory=$true)][string]$Label, [int]$Max=$null, [int]$Value=$null'; Names=@('Label','Max','Value'); Data='Progress'; Reply=$false },
    @{ Path='window_show_grid'; Command='window.grid'; Signature='[string]$Title=$null, [Parameter(Mandatory=$true)][array]$Data'; Names=@('Title','Data'); Data='Grid'; Reply=$false },
    @{ Path='window_show_text'; Command='window.text'; Signature='[Parameter(Mandatory=$true)][string]$Text, [string]$Language=$null'; Names=@('Text','Language'); Data='WindowText'; Reply=$false },
    @{ Path='file_open'; Command='file.open'; Signature='[bool]$CanSelectMany=$false, [hashtable]$Filters=$null'; Names=@('CanSelectMany','Filters'); Data='File'; Reply=$true },
    @{ Path='file_openFolder'; Command='file.openFolder'; Signature='[bool]$CanSelectMany=$false'; Names=@('CanSelectMany'); Data='File'; Reply=$true },
    @{ Path='file_save'; Command='file.save'; Signature='[hashtable]$Filters=$null'; Names=@('Filters'); Data='File'; Reply=$true },
    @{ Path='file_showOpen'; Command='file.showOpen'; Signature='[Parameter(Mandatory=$true)][string]$Label, [bool]$CanSelectMany=$false, [hashtable]$Filters=$null, [string[]]$Buttons=$null'; Names=@('Label','CanSelectMany','Filters','Buttons'); Data='File'; Reply=$true },
    @{ Path='file_showOpenFolder'; Command='file.showOpenFolder'; Signature='[Parameter(Mandatory=$true)][string]$Label, [bool]$CanSelectMany=$false, [string[]]$Buttons=$null'; Names=@('Label','CanSelectMany','Buttons'); Data='File'; Reply=$true },
    @{ Path='file_showSave'; Command='file.showSave'; Signature='[Parameter(Mandatory=$true)][string]$Label, [hashtable]$Filters=$null, [string[]]$Buttons=$null'; Names=@('Label','Filters','Buttons'); Data='File'; Reply=$true }
)
foreach ($row in $uiRows) { Add-UiTableMethod -Target $script:Ui -Row $row }
