# Asks Windows to move every program's idle memory out of RAM (EmptyWorkingSet), so a model that page-locks RAM
# finds more of it available. Programs fault back the pages they use. Prints available RAM before and after.
Add-Type -Namespace Win -Name Psapi -MemberDefinition @'
[DllImport("psapi.dll")] public static extern bool EmptyWorkingSet(IntPtr hProcess);
[DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
[DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
'@
$avail = { [math]::Round((Get-Counter '\Memory\Available MBytes').CounterSamples[0].CookedValue / 1024, 2) }
$before = & $avail
$trimmed = 0
foreach ($p in Get-Process) {
    # PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA
    $h = [Win.Psapi]::OpenProcess(0x1100, $false, $p.Id)
    if ($h -eq [IntPtr]::Zero) { continue }
    if ([Win.Psapi]::EmptyWorkingSet($h)) { $trimmed++ }
    [void][Win.Psapi]::CloseHandle($h)
}
Start-Sleep -Seconds 5
$after = & $avail
"{""trimmed"":$trimmed,""available_gib_before"":$before,""available_gib_after"":$after}"
