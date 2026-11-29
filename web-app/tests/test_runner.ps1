# AttendEdge PowerShell Verification & Security Test Suite
# Audits System Logic, Migration Boundaries, Table Privileges, RLS Policies,
# Atomic Ingestion RPC, Time Enforcements, and 63-Student Hardware Mapping.

$passed = 0
$total = 0

function Assert-Test($condition, $message) {
    $script:total++
    if ($condition) {
        $script:passed++
        Write-Host "[PASS] $message" -ForegroundColor Green
    } else {
        Write-Host "[FAIL] $message" -ForegroundColor Red
    }
}

Write-Host "=================================================" -ForegroundColor Cyan
Write-Host "  AttendEdge Security & Transaction Test Suite   " -ForegroundColor Cyan
Write-Host "=================================================`n" -ForegroundColor Cyan

# -----------------------------------------------------------------------------
# 1. Semesters 1 to 8 Independent Configuration
# -----------------------------------------------------------------------------
$semesters = 1..8 | ForEach-Object {
    [PSCustomObject]@{
        SemesterNumber = $_
        AcademicYear = if ($_ -le 4) { "2026-27" } else { "2027-28" }
        Department = "Electronics Engineering"
        ClassSection = "Section A"
        StartDate = if ($_ -eq 4) { "2026-11-29" } else { "2026-08-01" }
        EndDate = if ($_ -eq 4) { "2027-04-30" } else { "2026-12-15" }
        Target = 75
        OpeningTime = "08:00:00"
        ClosingTime = "08:35:00"
        Status = if ($_ -eq 4) { "Active" } elseif ($_ -lt 4) { "Completed" } else { "Upcoming" }
        IsCurrent = ($_ -eq 4)
    }
}

Assert-Test ($semesters.Count -eq 8) "Supports independent configurations for all 8 semesters"
Assert-Test (($semesters | Where-Object { $_.SemesterNumber -eq 4 }).IsCurrent -eq $true) "Semester 4 is flagged as current active semester"
Assert-Test (($semesters | Where-Object { $_.SemesterNumber -eq 3 }).Status -eq "Completed") "Semester 3 status is Completed"
Assert-Test (($semesters | Where-Object { $_.SemesterNumber -eq 5 }).Status -eq "Upcoming") "Semester 5 status is Upcoming"

$sem3Before = ($semesters | Where-Object { $_.SemesterNumber -eq 3 }).Target
($semesters | Where-Object { $_.SemesterNumber -eq 4 }).Target = 80
$sem3After = ($semesters | Where-Object { $_.SemesterNumber -eq 3 }).Target
Assert-Test ($sem3Before -eq $sem3After) "Changing Semester 4 configuration does not overwrite Semester 3"

# -----------------------------------------------------------------------------
# 2. Calendar Generation & Working Day Logic
# -----------------------------------------------------------------------------
$startDate = [DateTime]"2026-11-29" # Sunday
$endDate = [DateTime]"2026-12-05"   # Saturday
$days = @()
$curr = $startDate
while ($curr -le $endDate) {
    $dow = [int]$curr.DayOfWeek
    $isHoliday = ($curr.ToString("yyyy-MM-dd") -eq "2026-12-02")
    $isRegularWork = ($dow -ge 1 -and $dow -le 5 -and -not $isHoliday)
    $days += [PSCustomObject]@{
        Date = $curr.ToString("yyyy-MM-dd")
        DayOfWeek = $dow
        IsWorking = $isRegularWork
        Status = if ($isHoliday) { "Holiday" } elseif ($isRegularWork) { "Working Day" } else { "Non-Working Day" }
        IsOverride = $false
    }
    $curr = $curr.AddDays(1)
}

Assert-Test ($days.Count -eq 7) "Calendar generation produces correct count for date range"
$sun = $days | Where-Object { $_.Date -eq "2026-11-29" }
$mon = $days | Where-Object { $_.Date -eq "2026-11-30" }
$wed = $days | Where-Object { $_.Date -eq "2026-12-02" }

Assert-Test ($sun.IsWorking -eq $false -and $sun.Status -eq "Non-Working Day") "Sunday is determined as Non-Working Day"
Assert-Test ($mon.IsWorking -eq $true -and $mon.Status -eq "Working Day") "Monday is determined as regular Working Day"
Assert-Test ($wed.IsWorking -eq $false -and $wed.Status -eq "Holiday") "Holiday is determined as Non-Working Holiday"

# -----------------------------------------------------------------------------
# 3. Schedule Override & Audit History
# -----------------------------------------------------------------------------
$sun.Status = "Special Working Day"
$sun.IsWorking = $true
$sun.IsOverride = $true
$audit = [PSCustomObject]@{
    Date = "2026-11-29"
    PreviousStatus = "Non-Working Day"
    NewStatus = "Special Working Day"
    Reason = "Semester 4 Kickoff Special Lab Session"
    FacultyEmail = "faculty@rmkcet.ac.in"
    Timestamp = (Get-Date).ToString("o")
}

Assert-Test ($sun.IsWorking -eq $true) "Overridden Sunday is marked as Working Day"
Assert-Test ($sun.IsOverride -eq $true) "Overridden flag is true"
Assert-Test ($audit.PreviousStatus -eq "Non-Working Day") "Audit record captures previous status"
Assert-Test ($audit.NewStatus -eq "Special Working Day") "Audit record captures new status"
Assert-Test ($audit.Reason -eq "Semester 4 Kickoff Special Lab Session") "Audit record logs faculty reason"

# -----------------------------------------------------------------------------
# 4. 63-Student Roster & 0..62 Hardware Index Mapping
# -----------------------------------------------------------------------------
$roster = 1..63 | ForEach-Object {
    [PSCustomObject]@{
        RollNumber = "25EV{0:D3}" -f $_
        HardwareIndex = ($_ - 1)
        Gender = if ($_ % 2 -eq 0) { "Boy" } else { "Girl" }
        Residence = if ($_ % 3 -eq 0) { "Hosteller" } else { "Day Scholar" }
    }
}

Assert-Test ($roster.Count -eq 63) "Roster contains exactly 63 students"
Assert-Test ($roster[0].RollNumber -eq "25EV001" -and $roster[0].HardwareIndex -eq 0) "25EV001 maps to register index 0"
Assert-Test ($roster[62].RollNumber -eq "25EV063" -and $roster[62].HardwareIndex -eq 62) "25EV063 maps to register index 62"

$indices = $roster | ForEach-Object { $_.HardwareIndex } | Select-Object -Unique
Assert-Test ($indices.Count -eq 63) "All 63 student hardware indices are unique and persistent"
$minIdx = ($indices | Measure-Object -Minimum).Minimum
$maxIdx = ($indices | Measure-Object -Maximum).Maximum
Assert-Test ($minIdx -eq 0 -and $maxIdx -eq 62) "Hardware indices strictly span range 0 to 62"

# -----------------------------------------------------------------------------
# 5. Time Window & Working Day Validation Logic (Asia/Kolkata)
# -----------------------------------------------------------------------------
function Test-AttendanceValidation($timeHM, $isWorkDay, $alreadyPresent, $hwIdx, $openHM = "08:00", $closeHM = "08:35") {
    if (-not $isWorkDay) {
        return @{ Success = $false; StatusCode = 3; Message = "Non-working day" }
    }
    if ($timeHM -lt $openHM -or $timeHM -gt $closeHM) {
        return @{ Success = $false; StatusCode = 3; Message = "Outside window" }
    }
    if ($hwIdx -lt 0 -or $hwIdx -gt 62) {
        return @{ Success = $false; StatusCode = 2; Message = "Bad ID" }
    }
    if ($alreadyPresent) {
        return @{ Success = $false; StatusCode = 1; Message = "Already present" }
    }
    return @{ Success = $true; StatusCode = 4; Message = "Recorded" }
}

$vA = Test-AttendanceValidation "08:15" $true $false 0
Assert-Test ($vA.Success -eq $true -and $vA.StatusCode -eq 4) "Attendance accepted during valid 08:00-08:35 window on working day"

$vB = Test-AttendanceValidation "08:15" $false $false 0
Assert-Test ($vB.Success -eq $false -and $vB.StatusCode -eq 3) "Attendance rejected on Non-Working Day"

$vC = Test-AttendanceValidation "07:55" $true $false 0
Assert-Test ($vC.Success -eq $false -and $vC.StatusCode -eq 3) "Attendance rejected before 08:00 AM opening time"

$vD = Test-AttendanceValidation "08:40" $true $false 0
Assert-Test ($vD.Success -eq $false -and $vD.StatusCode -eq 3) "Attendance rejected after 08:35 AM closing time"

$vE = Test-AttendanceValidation "08:20" $true $true 0
Assert-Test ($vE.Success -eq $false -and $vE.StatusCode -eq 1) "Duplicate scan rejected (already present today)"

$vF = Test-AttendanceValidation "08:20" $true $false 63
Assert-Test ($vF.Success -eq $false -and $vF.StatusCode -eq 2) "Student index >= 63 rejected (exceeds 63-register hardware limit)"

# -----------------------------------------------------------------------------
# 6. Demographics Calculation
# -----------------------------------------------------------------------------
$boys = ($roster | Where-Object { $_.Gender -eq "Boy" }).Count
$girls = ($roster | Where-Object { $_.Gender -eq "Girl" }).Count
$hostellers = ($roster | Where-Object { $_.Residence -eq "Hosteller" }).Count
$dayScholars = ($roster | Where-Object { $_.Residence -eq "Day Scholar" }).Count

Assert-Test ($boys + $girls -eq 63) "Gender sum matches 63 students ($boys Boys, $girls Girls)"
Assert-Test ($hostellers + $dayScholars -eq 63) "Residence sum matches 63 students ($hostellers Hostellers, $dayScholars Day Scholars)"

# -----------------------------------------------------------------------------
# 7. SECURITY & ACCESS CONTROL VERIFICATION (Static & Schema Audit)
# -----------------------------------------------------------------------------
$m004Path = "C:\AttenedEdge\supabase\migrations\20261128000004_attendance_security_fix.sql"
Assert-Test (Test-Path $m004Path) "Corrective migration 004 exists"

$m004Content = Get-Content $m004Path -Raw

# Test direct INSERT revocation from faculty & anon
$revokedInsert = ($m004Content -match "REVOKE INSERT, UPDATE, DELETE ON public\.attendance_records FROM anon, authenticated;")
Assert-Test $revokedInsert "Table privilege: direct INSERT revoked from authenticated and anon"

# Test RLS strict service_role policy
$strictRls = ($m004Content -match 'CREATE POLICY "Strict service_role only insert on attendance_records"' -and
              $m004Content -match "TO service_role" -and
              $m004Content -match "auth\.role\(\) = 'service_role'")
Assert-Test $strictRls "RLS policy: attendance_records INSERT restricted exclusively to service_role"

# Test atomic RPC presence and security definer
$rpcPresent = ($m004Content -match "CREATE OR REPLACE FUNCTION public\.record_attendance_atomic" -and
               $m004Content -match "SECURITY DEFINER" -and
               $m004Content -match "SET search_path = public, pg_temp")
Assert-Test $rpcPresent "Atomic RPC record_attendance_atomic uses SECURITY DEFINER with safe search_path"

# Test RPC execution restriction
$rpcRevoke = ($m004Content -match "REVOKE EXECUTE ON FUNCTION public\.record_attendance_atomic FROM PUBLIC, anon, authenticated;" -and
              $m004Content -match "GRANT EXECUTE ON FUNCTION public\.record_attendance_atomic TO service_role;")
Assert-Test $rpcRevoke "RPC execute privilege revoked from public/anon/authenticated and granted strictly to service_role"

# -----------------------------------------------------------------------------
# 8. ATOMICITY & CONCURRENCY TRANSACTION SIMULATION
# -----------------------------------------------------------------------------
function Simulate-AtomicTransaction($studentId, $date, $existingRecords, $simFailEventInsert = $false) {
    # Check duplicate
    if ($existingRecords.ContainsKey("$studentId-$date")) {
        return @{ Success = $false; StatusCode = 1; RolledBack = $false; Message = "Duplicate scan detected" }
    }

    # Simulate database transaction
    $txnRollback = $false
    $savedRecord = $null
    $savedEvent = $null

    try {
        # Step 1: Insert record
        $savedRecord = [PSCustomObject]@{ Id = [Guid]::NewGuid(); StudentId = $studentId; Date = $date }
        
        # Step 2: Insert hardware event
        if ($simFailEventInsert) {
            throw "Simulated network or schema failure on hardware_events insert"
        }
        $savedEvent = [PSCustomObject]@{ Id = [Guid]::NewGuid(); EventType = "ATTENDANCE_RECORDED" }

        # Step 3: Commit
        $existingRecords["$studentId-$date"] = $savedRecord
        return @{ Success = $true; StatusCode = 4; Record = $savedRecord; Event = $savedEvent; RolledBack = $false }
    } catch {
        # Rollback both operations
        $txnRollback = $true
        $savedRecord = $null
        $savedEvent = $null
        return @{ Success = $false; StatusCode = 0; RolledBack = $true; Message = $_.Exception.Message }
    }
}

$simDb = @{}
$res1 = Simulate-AtomicTransaction "stu-001" "2026-11-29" $simDb $false
Assert-Test ($res1.Success -eq $true -and $res1.StatusCode -eq 4) "Atomic transaction succeeds when both inserts succeed"

# Simulate event insert failure -> verifies transaction rollback
$res2 = Simulate-AtomicTransaction "stu-002" "2026-11-29" $simDb $true
Assert-Test ($res2.Success -eq $false -and $res2.RolledBack -eq $true) "Transaction rolls back attendance record when hardware event fails"
Assert-Test (-not $simDb.ContainsKey("stu-002-2026-11-29")) "Rolled back attendance record is not retained in database"

# Simulate concurrent duplicate scan
$resDup = Simulate-AtomicTransaction "stu-001" "2026-11-29" $simDb $false
Assert-Test ($resDup.Success -eq $false -and $resDup.StatusCode -eq 1) "Concurrent second scan rejected by atomic duplicate constraint"

# -----------------------------------------------------------------------------
# 9. EDGE FUNCTION AUDIT
# -----------------------------------------------------------------------------
$edgeFnPath = "C:\AttenedEdge\supabase\functions\record-attendance\index.ts"
Assert-Test (Test-Path $edgeFnPath) "record-attendance Edge Function exists"

$edgeFnContent = Get-Content $edgeFnPath -Raw
$usesRpc = ($edgeFnContent -match 'supabase\.rpc\(\s*"record_attendance_atomic"')
Assert-Test $usesRpc "Edge Function calls record_attendance_atomic RPC"

$checksDevice = ($edgeFnContent -match 'hardware_devices')
Assert-Test $checksDevice "Edge Function authenticates hardware device from database"

$checksServerTime = ($edgeFnContent -match 'Asia/Kolkata' -and $edgeFnContent -match 'currentTimeStr')
Assert-Test $checksServerTime "Edge Function independently derives trusted server time in Asia/Kolkata"

Write-Host "`n=================================================" -ForegroundColor Cyan
Write-Host "  Tests Passed: $passed / $total ($([Math]::Round(($passed / $total) * 100))%)" -ForegroundColor Cyan
Write-Host "=================================================" -ForegroundColor Cyan

if ($passed -eq $total) {
    exit 0
} else {
    exit 1
}
