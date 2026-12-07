$expectedRef = 'oyoubybpnvyhtvjaruct'
$secureUri = Read-Host 'Paste the new IPv4 Session Pooler URI' -AsSecureString
$ptr = [IntPtr]::Zero

function Write-SafeOutput($items, $uri) {
    foreach ($item in $items) {
        $line = ([string]$item).Replace($uri, '[REDACTED_URI]')
        $line = [regex]::Replace($line, '(?i)postgres(?:ql)?://[^\s]+', '[REDACTED_CONNECTION_URI]')
        Write-Output $line
    }
}

try {
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureUri)
    $env:SUPABASE_DB_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    $ptr = [IntPtr]::Zero

    try {
        $parsed = [Uri]$env:SUPABASE_DB_URL
    } catch {
        throw 'URI invalid. Check that it is one line and password characters are URL-encoded.'
    }

    $user = [Uri]::UnescapeDataString(($parsed.UserInfo -split ':', 2)[0])
    $schemeValid = ($parsed.Scheme -eq 'postgres') -or ($parsed.Scheme -eq 'postgresql')
    $hostValid = $parsed.Host -match '\.pooler\.supabase\.com$'
    $portValid = $parsed.Port -eq 5432
    $userValid = $user -eq "postgres.$expectedRef"
    if (-not ($schemeValid -and $hostValid -and $portValid -and $userValid)) {
        Write-Output "URI format checks: scheme=$schemeValid; pooler_host=$hostValid; port_5432=$portValid; target_project_user=$userValid"
        throw 'URI does not match the confirmed project Session Pooler. Nothing was run.'
    }

    Write-Output "Validated target project: $expectedRef"
    $remote = "--remote=$($env:SUPABASE_DB_URL)"

    $history = & npx supabase migration list $remote 2>&1
    $historyExit = $LASTEXITCODE
    Write-SafeOutput $history $env:SUPABASE_DB_URL
    if ($historyExit -ne 0) {
        throw 'Migration-history check failed; dry run not started.'
    }

    $preview = & npx supabase db push --dry-run --skip-vault $remote 2>&1
    $previewExit = $LASTEXITCODE
    Write-SafeOutput $preview $env:SUPABASE_DB_URL
    if ($previewExit -ne 0) {
        throw 'Dry run failed; no migrations were applied.'
    }
} finally {
    if ($ptr -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    }
    Remove-Item Env:\SUPABASE_DB_URL -ErrorAction SilentlyContinue
    Remove-Variable secureUri, parsed, user, remote, history, preview -ErrorAction SilentlyContinue
}
