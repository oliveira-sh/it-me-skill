# Reads JSON lines (one command each) from -In and writes what PowerShell's own parser sees. Nothing is executed.
param([string]$In, [string]$Out)
$utf8 = New-Object Text.UTF8Encoding $false
$writer = New-Object IO.StreamWriter $Out, $false, $utf8
$escape = { param($s) if ($null -eq $s) { '' } else { [Uri]::EscapeDataString([string]$s) } }
foreach ($line in [IO.File]::ReadAllLines($In, $utf8)) {
    if (-not $line) { continue }
    $command = ConvertFrom-Json $line
    $tokens = $null; $errors = $null
    $ast = [Management.Automation.Language.Parser]::ParseInput($command, [ref]$tokens, [ref]$errors)
    $row = New-Object Text.StringBuilder
    [void]$row.Append($errors.Count).Append("`t").Append($ast.EndBlock.Statements.Count)
    foreach ($node in $ast.FindAll({ $true }, $true)) {
        $type = $node.GetType().Name
        $value = ''
        if ($type -eq 'CommandAst') { $value = "$($node.InvocationOperator)/$($node.Redirections.Count)/$($node.GetCommandName())" }
        elseif ($type -eq 'CommandParameterAst') { $value = $node.ParameterName }
        elseif ($type -eq 'VariableExpressionAst') { $value = $node.VariablePath.UserPath }
        elseif ($type -like '*StringConstantExpressionAst') { $value = $node.Value }
        elseif ($type -like '*Expandable*') { $value = $node.Value }
        [void]$row.Append("`t").Append($type).Append('=').Append([Uri]::EscapeDataString([string]$value))
    }
    $writer.WriteLine($row.ToString())
}
$writer.Dispose()
