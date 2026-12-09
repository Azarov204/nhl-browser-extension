# Checks that the unofficial NHL API still has everything the extension reads.
# Run it locally, or let .github/workflows/api-check.yml run it every day.
# Exits with 1 if anything is missing. Works in Windows PowerShell 5.1 and PowerShell 7.
#
#   powershell -ExecutionPolicy Bypass -File tests\check-api.ps1

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Base = 'https://api-web.nhle.com/v1'
# A finished shootout game: it has every section the extension can show.
$SampleDate = '2026-12-02'
$SampleGame = 2026020447
$DelayMs = 500
$StatCategories = 'sog', 'faceoffWinningPctg', 'powerPlay', 'pim', 'hits', 'blockedShots', 'giveaways', 'takeaways'
$RequiredFlags = 'id', 'standingsEnd', 'conferencesInUse', 'divisionsInUse', 'wildcardInUse', 'pointForOTlossInUse', 'tiesInUse'

$script:Problems = New-Object System.Collections.ArrayList
$script:Notes = New-Object System.Collections.ArrayList

function Add-Problem([string]$Message) {
    [void]$script:Problems.Add($Message)
    Write-Host "  MISSING  $Message"
}

function Add-Note([string]$Message) {
    [void]$script:Notes.Add($Message)
    Write-Host "  note     $Message"
}

# Downloads as bytes so accented names stay intact in both PowerShell versions.
function Get-Url([string]$Url, [string]$Method = 'GET') {
    $lastError = $null
    foreach ($delay in 0, 5, 20) {
        if ($delay) {
            Write-Host "  retrying in $delay seconds..."
            Start-Sleep -Seconds $delay
        }
        try {
            $request = [System.Net.WebRequest]::Create($Url)
            $request.Method = $Method
            $request.UserAgent = 'nhl-scores-extension API check'
            $request.Timeout = 30000
            $response = $request.GetResponse()
            try {
                if ($Method -eq 'HEAD') { return $null }
                $buffer = New-Object System.IO.MemoryStream
                $response.GetResponseStream().CopyTo($buffer)
                return [System.Text.Encoding]::UTF8.GetString($buffer.ToArray())
            } finally {
                $response.Close()
            }
        } catch {
            $lastError = $_.Exception.Message
        }
    }
    throw "$Url failed after 3 tries: $lastError"
}

function Get-Json([string]$Path) {
    Start-Sleep -Milliseconds $DelayMs
    Write-Host "GET /$Path"
    try {
        return (Get-Url "$Base/$Path") | ConvertFrom-Json
    } catch {
        Add-Problem "/$Path could not be read: $($_.Exception.Message)"
        return $null
    }
}

# Follows a dotted path such as "name.default". Returns $true if it leads to a value.
function Test-Field($Object, [string]$Path) {
    $node = $Object
    foreach ($part in $Path.Split('.')) {
        if ($null -eq $node) { return $false }
        if ($node.PSObject.Properties.Name -notcontains $part) { return $false }
        $node = $node.$part
    }
    return $null -ne $node
}

function Assert-Fields([string]$Where, $Object, [string[]]$Fields) {
    foreach ($field in $Fields) {
        if (-not (Test-Field $Object $field)) { Add-Problem "$Where -> $field" }
    }
}

# ---------- scores ----------
$score = Get-Json "score/$SampleDate"
if ($score) {
    Assert-Fields "/score/{date}" $score @('games')
    $game = @($score.games) | Where-Object { $_.id -eq $SampleGame } | Select-Object -First 1
    if (-not $game) {
        Add-Problem "/score/$SampleDate no longer lists sample game $SampleGame"
    } else {
        Assert-Fields "/score/{date} game" $game @(
            'id', 'gameType', 'gameDate', 'startTimeUTC', 'gameState', 'gameScheduleState', 'venue.default',
            'tvBroadcasts', 'gameCenterLink', 'goals',
            'periodDescriptor.number', 'periodDescriptor.periodType', 'periodDescriptor.maxRegulationPeriods',
            'awayTeam.abbrev', 'awayTeam.name.default', 'awayTeam.logo', 'awayTeam.score',
            'homeTeam.abbrev', 'homeTeam.name.default', 'homeTeam.logo', 'homeTeam.score'
        )
        $goal = @($game.goals) | Select-Object -First 1
        if ($goal) {
            Assert-Fields "/score/{date} goal" $goal @(
                'periodDescriptor.number', 'periodDescriptor.periodType', 'timeInPeriod', 'name.default',
                'teamAbbrev', 'goalsToDate', 'strength', 'awayScore', 'homeScore'
            )
        } else {
            Add-Problem "/score/$SampleDate sample game has no goals"
        }
    }
}

$now = Get-Json "score/$((Get-Date).ToString('yyyy-MM-dd'))"
if ($now) {
    Assert-Fields "/score/{today}" $now @('games')
    $live = @($now.games) | Where-Object { $_.gameState -in 'LIVE', 'CRIT' } | Select-Object -First 1
    if ($live) {
        Assert-Fields "/score/{today} live game" $live @('clock.timeRemaining', 'clock.secondsRemaining', 'clock.inIntermission', 'periodDescriptor.number')
    } else {
        Add-Note 'No game is live right now, so the live clock fields were not checked.'
    }
    $states = 'FUT', 'PRE', 'LIVE', 'CRIT', 'FINAL', 'OFF'
    foreach ($g in @($now.games)) {
        if ($g.gameState -notin $states) { Add-Problem "/score/{today} has an unknown game state: $($g.gameState)" }
    }
}

# ---------- one game ----------
$rail = Get-Json "gamecenter/$SampleGame/right-rail"
if ($rail) {
    Assert-Fields "right-rail" $rail @('linescore.byPeriod', 'linescore.totals.away', 'linescore.totals.home', 'shotsByPeriod', 'teamGameStats')
    $period = @($rail.linescore.byPeriod) | Select-Object -First 1
    if ($period) { Assert-Fields "right-rail linescore period" $period @('periodDescriptor.number', 'periodDescriptor.periodType', 'away', 'home') }
    $shots = @($rail.shotsByPeriod) | Select-Object -First 1
    if ($shots) { Assert-Fields "right-rail shots period" $shots @('periodDescriptor.number', 'away', 'home') }
    $categories = @($rail.teamGameStats) | ForEach-Object { $_.category }
    foreach ($category in $StatCategories) {
        if ($categories -notcontains $category) { Add-Problem "right-rail teamGameStats -> $category" }
    }
    $stat = @($rail.teamGameStats) | Select-Object -First 1
    if ($stat) { Assert-Fields "right-rail stat" $stat @('category', 'homeValue', 'awayValue') }
}

$box = Get-Json "gamecenter/$SampleGame/boxscore"
if ($box) {
    foreach ($side in 'homeTeam', 'awayTeam') {
        $goalie = @($box.playerByGameStats.$side.goalies) | Where-Object { $_.toi -ne '00:00' } | Select-Object -First 1
        if ($goalie) {
            Assert-Fields "boxscore $side goalie" $goalie @('name.default', 'toi', 'goalsAgainst', 'shotsAgainst', 'saves', 'savePctg', 'decision')
        } else {
            Add-Problem "boxscore -> playerByGameStats.$side.goalies"
        }
    }
}

# ---------- standings ----------
$standings = Get-Json 'standings/now'
if ($standings) {
    $teams = @($standings.standings)
    if ($teams.Count -eq 0) {
        Add-Problem '/standings/now has no teams'
    } else {
        $fields = @(
            'teamName.default', 'teamCommonName.default', 'teamAbbrev.default', 'teamLogo',
            'conferenceName', 'divisionName', 'conferenceSequence', 'divisionSequence', 'leagueSequence', 'wildcardSequence',
            'gamesPlayed', 'wins', 'losses', 'otLosses', 'points'
        )
        Assert-Fields '/standings/now team' $teams[0] $fields

        # A new, moved or renamed team needs an entry in popup/teams.js.
        $teamsSource = Get-Content -Raw -Encoding UTF8 (Join-Path (Join-Path $PSScriptRoot '..') 'popup/teams.js')
        $known = [regex]::Matches($teamsSource, '(?m)^\s*([A-Z]{3}):\s*\{') | ForEach-Object { $_.Groups[1].Value }
        $actual = $teams | ForEach-Object { $_.teamAbbrev.default }
        foreach ($abbrev in $actual) {
            if ($known -notcontains $abbrev) { Add-Problem "Team $abbrev is not in popup/teams.js" }
        }
        foreach ($abbrev in $known) {
            if ($actual -notcontains $abbrev) { Add-Problem "Team $abbrev is in popup/teams.js but no longer in the standings" }
        }
        foreach ($team in $teams) {
            if ($team.teamName.default -and $known -contains $team.teamAbbrev.default) {
                $line = [regex]::Match($teamsSource, "(?m)^\s*$($team.teamAbbrev.default):\s*\{\s*name:\s*""([^""]+)""")
                if ($line.Success -and $line.Groups[1].Value -ne $team.teamName.default) {
                    Add-Problem "Team $($team.teamAbbrev.default) is now '$($team.teamName.default)', but popup/teams.js says '$($line.Groups[1].Value)'"
                }
            }
        }

        # Logos come from a different host, so check that it still serves them.
        try {
            Get-Url $teams[0].teamLogo 'HEAD' | Out-Null
        } catch {
            Add-Problem "Team logo could not be loaded: $($_.Exception.Message)"
        }
    }
}

# Teams have no streak until they've played, so this uses a date well into a season.
$pastStandings = Get-Json "standings/$SampleDate"
if ($pastStandings) {
    $team = @($pastStandings.standings) | Select-Object -First 1
    if ($team) {
        Assert-Fields '/standings/{date} team' $team @('streakCode', 'streakCount')
    } else {
        Add-Problem "/standings/$SampleDate has no teams"
    }
}

$schedule = Get-Json "schedule/$SampleDate"
if ($schedule) {
    $scheduled = @($schedule.gameWeek | ForEach-Object { $_.games }) | Select-Object -First 1
    if ($scheduled) {
        Assert-Fields '/schedule/{date} game' $scheduled @('gameType', 'gameState', 'startTimeUTC', 'awayTeam.abbrev', 'awayTeam.score', 'homeTeam.abbrev', 'homeTeam.score')
    } else {
        Add-Problem "/schedule/$SampleDate has no games"
    }
}

$seasons = Get-Json 'standings-season'
if ($seasons) {
    $list = @($seasons.seasons)
    if ($list.Count -lt 100) {
        Add-Problem "/standings-season lists only $($list.Count) seasons"
    } else {
        Assert-Fields '/standings-season season' $list[0] $RequiredFlags
    }
}

# ---------- report ----------
$passed = $script:Problems.Count -eq 0
$lines = @()
if ($passed) {
    $lines += 'NHL API check passed: everything the extension reads is still there.'
} else {
    $lines += "NHL API check FAILED with $($script:Problems.Count) problem(s):"
    $lines += $script:Problems | ForEach-Object { "- $_" }
}
$lines += $script:Notes | ForEach-Object { "- Note: $_" }

Write-Host ''
$lines | ForEach-Object { Write-Host $_ }
if ($env:GITHUB_STEP_SUMMARY) {
    $lines -join "`n" | Out-File -FilePath $env:GITHUB_STEP_SUMMARY -Append -Encoding utf8
}
if (-not $passed) { exit 1 }
