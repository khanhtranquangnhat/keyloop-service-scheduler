# Mutation check: proves the tests fail when a critical rule is broken. Usage: powershell -File scripts/mutation-check.ps1
# Deliberately breaks one rule at a time, runs the relevant tests, and always restores the file.
$root = Split-Path -Parent $PSScriptRoot
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
$env:FORCE_COLOR = '0'

$mutations = @(
  @{ Name = 'Drop vehicle exclusion constraint (BR-012a)'; File = 'db\migrations\001_initial_schema.sql';
     From = "  CONSTRAINT appointments_no_vehicle_overlap EXCLUDE USING gist (`n    vehicle_id WITH =,`n    tstzrange(start_at, end_at, '[)') WITH &&`n  ) WHERE (status IN ('Scheduled', 'Checked-in'))";
     To = "  CONSTRAINT appointments_no_vehicle_overlap CHECK (true)"; Tests = 'test/booking test/concurrency'; PreFix = "  ) WHERE (status IN ('Scheduled', 'Checked-in')),`n`n  CONSTRAINT appointments_no_vehicle_overlap" },
  @{ Name = 'Skip lead-time check (BR-007)'; File = 'src\appointments\booking.service.ts';
     From = 'if (!meetsLeadTime(interval.start, this.clock.now())) {'; To = 'if (false) {'; Tests = 'test/booking' },
  @{ Name = 'Allow check-in at exactly start+30 (BR-013a)'; File = 'src\appointments\domain\appointment-status.ts';
     From = 'if (t >= start.getTime() + NO_SHOW_GRACE_MINUTES * MINUTE_MS) return ''closed'';'; To = 'if (t > start.getTime() + NO_SHOW_GRACE_MINUTES * MINUTE_MS) return ''closed'';'; Tests = 'src/appointments/domain'; Unit = $true },
  @{ Name = 'Remove ordered advisory locks (DEC-013)'; File = 'src\appointments\appointments.repository.ts';
     From = "await client.query('SELECT pg_advisory_xact_lock(hashtextextended(`$1, 0))', [key]);"; To = 'void key;'; Tests = 'test/concurrency' },
  @{ Name = 'Staff may act on other dealerships (BR-015)'; File = 'src\appointments\appointment-lifecycle.service.ts';
     From = 'if (actor.dealershipId !== appointment.dealershipId) {'; To = 'if (false) {'; Tests = 'test/lifecycle test/vehicles-history' }
)

foreach ($m in $mutations) {
  $path = Join-Path $root $m.File
  $original = [IO.File]::ReadAllText($path)
  $normalized = $original -replace "`r`n", "`n"
  if (-not $normalized.Contains($m.From)) { "SKIP (pattern not found): $($m.Name)"; continue }
  try {
    [IO.File]::WriteAllText($path, $normalized.Replace($m.From, $m.To))
    $config = if ($m.Unit) { 'jest.unit.config.js' } else { 'jest.int.config.js' }
    $jestArgs = @('jest', '--config', $config, '--runInBand') + $m.Tests.Split(' ')
    Push-Location $root
    $out = & npx.cmd @jestArgs 2>&1 | Out-String
    Pop-Location
    $summary = ([regex]::Match($out, 'Tests:\s+[^\r\n]+')).Value
    if (-not $summary) { "NO RESULT for $($m.Name):"; $out.Substring(0, [Math]::Min(800, $out.Length)); continue }
    $verdict = if ($summary -match 'failed') { 'CAUGHT' } else { 'SURVIVED' }
    "{0,-9} {1,-48} {2}" -f $verdict, $m.Name, $summary
  } finally {
    [IO.File]::WriteAllText($path, $original)
  }
}
