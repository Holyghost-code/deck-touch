# Lit la session média Windows en cours (Spotify, navigateur, lecteur…) et écrit une ligne JSON toutes les 1,5 s.
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, $type) {
  $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  [void]$t.Wait(6000)
  $t.Result
}
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$lastKey = ''
while ($true) {
  try {
    $s = $mgr.GetCurrentSession()
    if ($s) {
      $p = Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
      $pb = $s.GetPlaybackInfo()
      $o = [ordered]@{ ok = $true; app = $s.SourceAppUserModelId; title = $p.Title; artist = $p.Artist; album = $p.AlbumTitle; status = $pb.PlaybackStatus.ToString() }
      $key = "$($p.Title)|$($p.Artist)|$($p.AlbumTitle)"
      if ($key -ne $lastKey) {
        $lastKey = $key
        $o['thumb'] = ''
        if ($p.Thumbnail) {
          try {
            $st = Await ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
            $sz = [int]$st.Size
            $rd = New-Object Windows.Storage.Streams.DataReader($st.GetInputStreamAt(0))
            [void](Await ($rd.LoadAsync([uint32]$sz)) ([uint32]))
            $b = New-Object byte[] $sz
            $rd.ReadBytes($b)
            $ct = if ($st.ContentType) { $st.ContentType } else { 'image/jpeg' }
            $o['thumb'] = 'data:' + $ct + ';base64,' + [Convert]::ToBase64String($b)
          } catch { $o['thumbErr'] = $_.Exception.Message }
        }
      }
      ($o | ConvertTo-Json -Compress)
    } else { '{"ok":false}' }
  } catch {
    $m = ($_.Exception.Message -replace '[\r\n"\\]', ' ')
    '{"ok":false,"err":"' + $m + '"}'
  }
  [Console]::Out.Flush()
  Start-Sleep -Milliseconds 1500
}
