$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Speech | Out-Null
Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null

# Helper to await WinRT IAsyncOperation<T> in Windows PowerShell 5.1
$asTaskGeneric = @([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]

function Await-WinRtOp($winRtOp, [Type]$resultType) {
    $netTask = $asTaskGeneric.MakeGenericMethod($resultType).Invoke($null, @($winRtOp))
    $netTask.Wait(15000) | Out-Null
    return $netTask.Result
}

# Load WinRT SpeechSynthesis types
[void][Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType=WindowsRuntime]
[void][Windows.Storage.Streams.DataReader, Windows.Storage.Streams, ContentType=WindowsRuntime]

$script:StdoutLock = New-Object System.Object
function Write-JsonLine($obj) {
    $json = $obj | ConvertTo-Json -Compress -Depth 10
    [System.Threading.Monitor]::Enter($script:StdoutLock)
    try {
        [Console]::WriteLine($json)
        [Console]::Out.Flush()
    } finally {
        [System.Threading.Monitor]::Exit($script:StdoutLock)
    }
}

$script:AllWinRtVoices = @()
try {
    $script:AllWinRtVoices = @([Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices)
} catch {
    $script:AllWinRtVoices = @()
}

function Escape-XmlText([string]$text) {
    if ([string]::IsNullOrEmpty($text)) { return "" }
    return [System.Security.SecurityElement]::Escape($text)
}

function Build-ExpressiveSsml([string]$text, [string]$pitchStr, [string]$rateStr, [string]$lang) {
    $escaped = Escape-XmlText $text
    # Insert subtle natural breathing pauses after sentence boundaries
    $withBreaks = $escaped -replace '([.!?])\s+', '$1<break time="145ms"/> '
    $withBreaks = $withBreaks -replace ',\s+', ',<break time="70ms"/> '
    $xmlLang = if ([string]::IsNullOrWhiteSpace($lang)) { "en-US" } else { $lang }
    return "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='$xmlLang'><prosody pitch='$pitchStr' rate='$rateStr'>$withBreaks</prosody></speak>"
}

function Pick-WinRtVoice([string]$preferredCsv, [string]$preferredGender) {
    if ($script:AllWinRtVoices.Count -eq 0) { return $null }

    # 1. Match explicit preference list (comma-separated substrings, e.g. "Aria,Jenny,Heera,Zira")
    if (-not [string]::IsNullOrWhiteSpace($preferredCsv)) {
        $prefs = $preferredCsv.Split(",") | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" }
        foreach ($p in $prefs) {
            $hit = $script:AllWinRtVoices | Where-Object { $_.DisplayName -like "*$p*" -or $_.Id -like "*$p*" } | Select-Object -First 1
            if ($null -ne $hit) { return $hit }
        }
    }

    # 2. Prefer any installed Windows Natural / Neural English voice matching gender
    $enVoices = @($script:AllWinRtVoices | Where-Object { $_.Language -like "en*" })
    if ($enVoices.Count -eq 0) { $enVoices = $script:AllWinRtVoices }

    if (-not [string]::IsNullOrWhiteSpace($preferredGender)) {
        $natGender = $enVoices | Where-Object { $_.DisplayName -match "Natural|Neural|Online" -and $_.Gender.ToString() -eq $preferredGender } | Select-Object -First 1
        if ($null -ne $natGender) { return $natGender }
        $byGender = $enVoices | Where-Object { $_.Gender.ToString() -eq $preferredGender } | Select-Object -First 1
        if ($null -ne $byGender) { return $byGender }
    }

    return $enVoices[0]
}

function Synthesize-WavBase64($request) {
    $text = [string]$request.text
    if ([string]::IsNullOrWhiteSpace($text)) { throw "text is required" }
    $pitchStr = if ($request.pitch) { [string]$request.pitch } else { "+0%" }
    $rateStr = if ($request.rate) { [string]$request.rate } else { "1.02" }
    $preferredVoices = if ($request.preferredVoices) { [string]$request.preferredVoices } else { "" }
    $preferredGender = if ($request.gender) { [string]$request.gender } else { "" }

    if ($script:AllWinRtVoices.Count -gt 0) {
        $synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
        try {
            $voice = Pick-WinRtVoice $preferredVoices $preferredGender
            if ($null -ne $voice) { $synth.Voice = $voice }
            $lang = if ($null -ne $voice) { [string]$voice.Language } else { "en-US" }
            $ssml = Build-ExpressiveSsml $text $pitchStr $rateStr $lang
            $stream = Await-WinRtOp ($synth.SynthesizeSsmlToStreamAsync($ssml)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
            $size = [uint32]$stream.Size
            $reader = New-Object Windows.Storage.Streams.DataReader($stream.GetInputStreamAt(0))
            try {
                [void](Await-WinRtOp ($reader.LoadAsync($size)) ([uint32]))
                $bytes = New-Object byte[] $size
                $reader.ReadBytes($bytes)
                return [ordered]@{
                    mime = "audio/wav"
                    voice = if ($null -ne $voice) { [string]$voice.DisplayName } else { "Default" }
                    language = $lang
                    engine = "winrt-onecore-ssml"
                    base64 = [Convert]::ToBase64String($bytes)
                }
            } finally {
                $reader.Dispose()
                $stream.Dispose()
            }
        } finally {
            $synth.Dispose()
        }
    }

    # Fallback: System.Speech.Synthesis WAV memory stream
    $sapi = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $ms = New-Object System.IO.MemoryStream
    try {
        $sapi.SetOutputToWaveStream($ms)
        $sapi.Speak($text)
        return [ordered]@{
            mime = "audio/wav"
            voice = $sapi.Voice.Name
            language = $sapi.Voice.Culture.Name
            engine = "sapi5"
            base64 = [Convert]::ToBase64String($ms.ToArray())
        }
    } finally {
        $sapi.Dispose()
        $ms.Dispose()
    }
}

# Local Offline Windows Speech Recognition Engine (System.Speech.Recognition)
$script:Recognizer = $null
$script:IsListening = $false
$script:LastLevelAt = [DateTime]::MinValue

function Stop-LocalListening {
    $script:IsListening = $false
    if ($null -ne $script:Recognizer) {
        try { $script:Recognizer.RecognizeAsyncCancel() } catch {}
        try { $script:Recognizer.Dispose() } catch {}
        $script:Recognizer = $null
    }
    Write-JsonLine ([ordered]@{ event = "listening"; active = $false })
}

function Start-LocalListening {
    Stop-LocalListening
    $installed = @([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers())
    if ($installed.Count -eq 0) {
        throw "No Windows local speech recognizer is installed. Enable Speech Recognition in Windows Settings -> Time & Language -> Speech."
    }
    $chosen = ($installed | Where-Object { $_.Culture.Name -like "en*" } | Select-Object -First 1)
    if ($null -eq $chosen) { $chosen = $installed[0] }

    $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($chosen)
    $engine.SetInputToDefaultAudioDevice()
    $engine.BabbleTimeout = [TimeSpan]::FromSeconds(4)
    $engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds(12)
    $engine.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(650)
    $engine.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(900)

    # Free-form dictation grammar + boosted voice assistant commands
    $dictation = New-Object System.Speech.Recognition.DictationGrammar
    $dictation.Name = "SutradharDictation"
    $engine.LoadGrammar($dictation)

    $phrases = New-Object System.Speech.Recognition.Choices @(
        "stop", "pause", "resume", "continue", "cancel",
        "open chrome", "open notepad", "open calculator", "open settings", "open browser", "open terminal",
        "scroll down", "scroll up", "click submit", "click search", "summarize this", "explain this",
        "fix this error", "run tests", "close window", "minimize window", "maximize window", "hello", "thank you"
    )
    $gb = New-Object System.Speech.Recognition.GrammarBuilder($phrases)
    $gb.Culture = $chosen.Culture
    $cmdGrammar = New-Object System.Speech.Recognition.Grammar($gb)
    $cmdGrammar.Name = "SutradharQuickCommands"
    $cmdGrammar.Weight = 0.35
    $engine.LoadGrammar($cmdGrammar)

    Register-ObjectEvent -InputObject $engine -EventName SpeechHypothesized -Action {
        try {
            $txt = [string]$EventArgs.Result.Text
            if (-not [string]::IsNullOrWhiteSpace($txt)) {
                Write-JsonLine ([ordered]@{ event = "interim"; text = $txt.Trim() })
            }
        } catch {}
    } | Out-Null

    Register-ObjectEvent -InputObject $engine -EventName SpeechRecognized -Action {
        try {
            $txt = [string]$EventArgs.Result.Text
            $conf = [double]$EventArgs.Result.Confidence
            if (-not [string]::IsNullOrWhiteSpace($txt) -and $conf -ge 0.22) {
                Write-JsonLine ([ordered]@{ event = "final"; text = $txt.Trim(); confidence = [Math]::Round($conf, 2) })
            }
        } catch {}
    } | Out-Null

    Register-ObjectEvent -InputObject $engine -EventName AudioLevelUpdated -Action {
        try {
            $now = [DateTime]::UtcNow
            if (($now - $script:LastLevelAt).TotalMilliseconds -ge 110) {
                $script:LastLevelAt = $now
                Write-JsonLine ([ordered]@{ event = "audio_level"; level = [int]$EventArgs.AudioLevel })
            }
        } catch {}
    } | Out-Null

    Register-ObjectEvent -InputObject $engine -EventName RecognizeCompleted -Action {
        try {
            if ($null -ne $EventArgs.Error) {
                Write-JsonLine ([ordered]@{ event = "error"; message = $EventArgs.Error.Message })
            }
            if ($script:IsListening -and -not $EventArgs.Cancelled) {
                $script:IsListening = $false
                Write-JsonLine ([ordered]@{ event = "listening"; active = $false })
            }
        } catch {}
    } | Out-Null

    $script:Recognizer = $engine
    $script:IsListening = $true
    $engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
    Write-JsonLine ([ordered]@{ event = "listening"; active = $true; recognizer = $chosen.Name })
    return [ordered]@{ listening = $true; recognizer = $chosen.Name; culture = $chosen.Culture.Name }
}

function Process-VoiceRequest($request) {
    switch ([string]$request.command) {
        "health" {
            $recos = @([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() | ForEach-Object { "$($_.Name) ($($_.Culture.Name))" })
            $voices = @($script:AllWinRtVoices | ForEach-Object { [ordered]@{ name = [string]$_.DisplayName; lang = [string]$_.Language; gender = [string]$_.Gender; id = [string]$_.Id } })
            return [ordered]@{
                ready = $true
                sttReady = ($recos.Count -gt 0)
                recognizers = $recos
                voices = $voices
            }
        }
        "speak_wav" { return Synthesize-WavBase64 $request }
        "listen_start" { return Start-LocalListening }
        "listen_stop" { Stop-LocalListening; return [ordered]@{ listening = $false } }
        default { throw "Unsupported voice helper command: $($request.command)" }
    }
}

while ($true) {
    $line = [Console]::ReadLine()
    if ($null -eq $line) { break }
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try {
        $request = $line | ConvertFrom-Json
        $result = Process-VoiceRequest $request
        Write-JsonLine ([ordered]@{ id = [string]$request.id; ok = $true; data = $result })
    } catch {
        Write-JsonLine ([ordered]@{ id = [string]$request.id; ok = $false; error = $_.Exception.Message })
    }
}

Stop-LocalListening
