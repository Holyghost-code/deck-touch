param([string]$Dir)
$ErrorActionPreference = 'SilentlyContinue'
Get-ChildItem -Path $Dir -Filter *.dll | ForEach-Object { try { [void][System.Reflection.Assembly]::LoadFrom($_.FullName) } catch {} }
$c = New-Object LibreHardwareMonitor.Hardware.Computer
$c.IsCpuEnabled = $true
$c.IsGpuEnabled = $true
$c.IsMotherboardEnabled = $true
$c.IsMemoryEnabled = $true
$c.IsStorageEnabled = $true
$c.IsControllerEnabled = $true
$c.IsPsuEnabled = $true
$c.Open()
$wanted = @('Temperature','Fan','Power','Clock')
function Walk($hw, $list) {
  $hw.Update()
  foreach ($s in $hw.Sensors) {
    $t = $s.SensorType.ToString()
    if ($wanted -contains $t -and $s.Value -ne $null) {
      [void]$list.Add(@{ k = $hw.HardwareType.ToString(); h = $hw.Name; t = $t; n = $s.Name; v = [math]::Round([double]$s.Value, 1) })
    }
  }
  foreach ($sub in $hw.SubHardware) { Walk $sub $list }
}
while ($true) {
  $list = New-Object System.Collections.ArrayList
  foreach ($hw in $c.Hardware) { Walk $hw $list }
  Write-Output (ConvertTo-Json @{ s = $list } -Compress -Depth 4)
  Start-Sleep -Seconds 2
}
