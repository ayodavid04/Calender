# David's Planner: a small always-on-top side widget for the laptop. Shows what's on NOW and what's NEXT.
# Reads %APPDATA%\davids-planner\widget.json ({ url, key }); the key is the one in the planner's Settings > Phone widget.
# Click it to open the planner. Drag it to move (it remembers where). Right-click for Refresh / Close.
# Started at sign-in by the "Planner widget" shortcut in the Startup folder (see install.ps1).

Add-Type -AssemblyName PresentationFramework, PresentationCore, WindowsBase

$dir = Join-Path $env:APPDATA "davids-planner"
$cfg = Get-Content (Join-Path $dir "widget.json") -Raw | ConvertFrom-Json
$posFile = Join-Path $dir "widget-position.json"
$api = "$($cfg.url)/api/widget?key=$($cfg.key)"

[xml]$xaml = @"
<Window xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation"
        xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml"
        Title="Planner widget" Width="290" SizeToContent="Height" WindowStyle="None" ResizeMode="NoResize"
        AllowsTransparency="True" Background="Transparent" Topmost="True" ShowInTaskbar="False" ShowActivated="False">
  <Border Background="#F2161513" CornerRadius="14" Padding="16,14,16,14" BorderBrush="#33FFFFFF" BorderThickness="1">
    <StackPanel>
      <DockPanel Margin="0,0,0,10">
        <TextBlock x:Name="Day" DockPanel.Dock="Left" Foreground="#FF8A5B" FontSize="11" FontWeight="SemiBold" FontFamily="Segoe UI"/>
        <TextBlock x:Name="Done" HorizontalAlignment="Right" Foreground="#99FFFFFF" FontSize="11" FontFamily="Segoe UI"/>
      </DockPanel>

      <TextBlock Text="NOW" Foreground="#80FFFFFF" FontSize="10" FontWeight="Bold" FontFamily="Segoe UI"/>
      <TextBlock x:Name="NowTitle" Foreground="White" FontSize="17" FontWeight="SemiBold" FontFamily="Segoe UI" TextWrapping="Wrap" Margin="0,2,0,2"/>
      <TextBlock x:Name="NowSub" Foreground="#B3FFFFFF" FontSize="12" FontFamily="Segoe UI"/>
      <Border Height="4" CornerRadius="2" Background="#26FFFFFF" Margin="0,8,0,0" x:Name="BarBack">
        <Border x:Name="Bar" HorizontalAlignment="Left" Width="0" CornerRadius="2" Background="#FF8A5B"/>
      </Border>

      <Border Height="1" Background="#1FFFFFFF" Margin="0,12,0,10"/>

      <TextBlock Text="NEXT" Foreground="#80FFFFFF" FontSize="10" FontWeight="Bold" FontFamily="Segoe UI"/>
      <TextBlock x:Name="NextTitle" Foreground="White" FontSize="14" FontWeight="SemiBold" FontFamily="Segoe UI" TextWrapping="Wrap" Margin="0,2,0,2"/>
      <TextBlock x:Name="NextSub" Foreground="#B3FFFFFF" FontSize="12" FontFamily="Segoe UI"/>
      <TextBlock x:Name="Later" Foreground="#80FFFFFF" FontSize="11" FontFamily="Segoe UI" Margin="0,8,0,0" TextWrapping="Wrap"/>
    </StackPanel>
  </Border>
</Window>
"@

$win = [Windows.Markup.XamlReader]::Load((New-Object System.Xml.XmlNodeReader $xaml))
$ui = @{}
foreach ($n in "Day","Done","NowTitle","NowSub","Bar","BarBack","NextTitle","NextSub","Later") { $ui[$n] = $win.FindName($n) }

# Position: where it was last dragged, else bottom-right above the taskbar.
$wa = [System.Windows.SystemParameters]::WorkArea
$win.Left = $wa.Right - 290 - 12
$win.Top = $wa.Bottom - 260
if (Test-Path $posFile) {
  try { $p = Get-Content $posFile -Raw | ConvertFrom-Json; if ($p.left -ge $wa.Left -and $p.left -lt $wa.Right - 50 -and $p.top -ge $wa.Top -and $p.top -lt $wa.Bottom - 50) { $win.Left = $p.left; $win.Top = $p.top } } catch {}
}

$script:data = $null
$script:lastFetch = [datetime]::MinValue

function T([string]$iso) { [DateTimeOffset]::Parse($iso).LocalDateTime }
function Mins([TimeSpan]$s) {
  $m = [math]::Ceiling($s.TotalMinutes)
  if ($m -lt 1) { return "now" }
  if ($m -lt 60) { return "$m min" }
  $h = [math]::Floor($m / 60); $r = $m % 60
  if ($r -eq 0) { return "${h}h" } else { return "${h}h ${r}m" }
}

function Fetch {
  try {
    $script:data = Invoke-RestMethod -Uri $api -TimeoutSec 15 -Headers @{ "Cache-Control" = "no-cache" }
    $script:lastFetch = Get-Date
  } catch {
    if (-not $script:data) { $ui.NowTitle.Text = "Can't reach the planner"; $ui.NowSub.Text = "Retrying every minute" }
  }
}

function Draw {
  $d = $script:data
  if (-not $d) { return }
  $now = Get-Date
  if ($d.challenge) { $ui.Day.Text = "$($d.challenge.name)  ·  Day $($d.challenge.day) of $($d.challenge.of)" } else { $ui.Day.Text = $now.ToString("dddd d MMM") }
  $ui.Done.Text = "$($d.doneToday) of $($d.totalToday) done"

  # Things may have moved on since the last fetch: work it out from the times.
  $items = @()
  if ($d.now) { $items += $d.now }
  if ($d.next) { $items += @($d.next) }
  $cur = $items | Where-Object { (T $_.startAt) -le $now -and (T $_.endAt) -gt $now } | Select-Object -Last 1
  $up = @($items | Where-Object { (T $_.startAt) -gt $now })

  if ($cur) {
    $s = T $cur.startAt; $e = T $cur.endAt
    $ui.NowTitle.Text = $cur.title
    $steps = if ($cur.steps) { "  ·  $($cur.steps.done)/$($cur.steps.total) steps" } else { "" }
    $ui.NowSub.Text = "until $($e.ToString('HH:mm'))  ·  $(Mins ($e - $now)) left$steps"
    $frac = [math]::Min(1, [math]::Max(0, ($now - $s).TotalSeconds / [math]::Max(1, ($e - $s).TotalSeconds)))
    $ui.Bar.Width = [math]::Max(0, $ui.BarBack.ActualWidth * $frac)
    $ui.BarBack.Visibility = "Visible"
  } else {
    $ui.NowTitle.Text = "Free time"
    $ui.NowSub.Text = if ($up.Count) { "nothing on until $((T $up[0].startAt).ToString('HH:mm'))" } else { "nothing else today" }
    $ui.BarBack.Visibility = "Collapsed"
  }

  if ($up.Count) {
    $n = $up[0]; $ns = T $n.startAt
    $ui.NextTitle.Text = $n.title
    $when = if ($ns.Date -ne $now.Date) { "tomorrow " + $ns.ToString("HH:mm") } else { $ns.ToString("HH:mm") }
    $ui.NextSub.Text = "$when  ·  in $(Mins ($ns - $now))"
    $ui.Later.Text = (($up | Select-Object -Skip 1 -First 2) | ForEach-Object { "$((T $_.startAt).ToString('HH:mm'))  $($_.title)" }) -join "`n"
  } else {
    $ui.NextTitle.Text = "Nothing else planned"; $ui.NextSub.Text = ""; $ui.Later.Text = ""
  }

  # Refetch every minute, and straight away when a block starts or ends.
  $edge = $false
  foreach ($i in $items) { if ((T $i.startAt) -le $now -and (T $i.startAt) -gt $script:lastFetch) { $edge = $true } }
  if ($cur -and (T $cur.endAt) -le $now.AddSeconds(1)) { $edge = $true }
  if ($edge -or ($now - $script:lastFetch).TotalSeconds -ge 60) { Fetch }
}

# Click = open the planner, drag = move.
$win.Add_MouseLeftButtonDown({
  $start = $win.Left, $win.Top
  try { $win.DragMove() } catch {}
  if ([math]::Abs($win.Left - $start[0]) -lt 3 -and [math]::Abs($win.Top - $start[1]) -lt 3) {
    Start-Process "msedge.exe" "--app=$($cfg.url)"
  } else {
    @{ left = $win.Left; top = $win.Top } | ConvertTo-Json | Set-Content $posFile -Encoding utf8
  }
})

$menu = New-Object System.Windows.Controls.ContextMenu
$r = New-Object System.Windows.Controls.MenuItem; $r.Header = "Refresh"; $r.Add_Click({ Fetch; Draw }); [void]$menu.Items.Add($r)
$c = New-Object System.Windows.Controls.MenuItem; $c.Header = "Close"; $c.Add_Click({ $win.Close() }); [void]$menu.Items.Add($c)
$win.ContextMenu = $menu

$timer = New-Object System.Windows.Threading.DispatcherTimer
$timer.Interval = [TimeSpan]::FromSeconds(15)
$timer.Add_Tick({ Draw; $win.Topmost = $true })
$win.Add_ContentRendered({ Fetch; Draw; $timer.Start() })

[void]$win.ShowDialog()
