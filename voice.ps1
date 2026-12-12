# Nexa — reconnaissance vocale (processus d'aide, piloté par stdin).
# Moteur 1 : reconnaissance Windows en ligne (WinRT, très bonne qualité).
# Moteur 2 (secours, hors ligne) : SAPI / System.Speech.
# Protocole : on écrit « listen » sur stdin, il répond des lignes JSON sur stdout.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding $false

function Send($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress)); [Console]::Out.Flush() }

$testWav = $env:NEXA_VOICE_WAV
$engine = $null
$note = ''

function Await($op, [Type]$type) {
  $m = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  } | Select-Object -First 1
  $task = $m.MakeGenericMethod($type).Invoke($null, @($op))
  $null = $task.Wait(-1)
  return $task.Result
}

function AsTask($op, [Type]$type) {
  $m = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  } | Select-Object -First 1
  return $m.MakeGenericMethod($type).Invoke($null, @($op))
}

function New-Sapi {
  Add-Type -AssemblyName System.Speech
  $e = New-Object System.Speech.Recognition.SpeechRecognitionEngine (New-Object System.Globalization.CultureInfo 'fr-FR')
  $dict = New-Object System.Speech.Recognition.DictationGrammar
  $dict.Weight = 0.3
  $e.LoadGrammar($dict)
  # Commandes connues (fournies par Nexa) : bien mieux reconnues que la dictée libre
  $phrases = @(($env:NEXA_VOICE_PHRASES -split '\|') | Where-Object { $_ })
  if ($phrases.Count -gt 0) {
    $choices = New-Object System.Speech.Recognition.Choices
    foreach ($p in $phrases) { $choices.Add($p) }
    $g = New-Object System.Speech.Recognition.Grammar (New-Object System.Speech.Recognition.GrammarBuilder $choices)
    $g.Weight = 1
    $e.LoadGrammar($g)
  }
  foreach ($prefix in @(($env:NEXA_VOICE_PREFIXES -split '\|') | Where-Object { $_ })) {
    $gb = New-Object System.Speech.Recognition.GrammarBuilder $prefix
    $gb.AppendDictation()
    $pg = New-Object System.Speech.Recognition.Grammar $gb
    $pg.Weight = 0.8
    $e.LoadGrammar($pg)
  }
  return $e
}

function Init-Sapi {
  $script:sapi = New-Sapi
  if ($testWav) { $script:sapi.SetInputToWaveFile($testWav) } else { $script:sapi.SetInputToDefaultAudioDevice() }
  $script:sapi.InitialSilenceTimeout = [TimeSpan]::FromSeconds(6)
  $script:sapi.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(900)
  $script:engine = 'sapi'
}

if (-not $testWav) {
  try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Media.SpeechRecognition.SpeechRecognizer, Windows.Media.SpeechRecognition, ContentType = WindowsRuntime]
    $null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
    $rec = New-Object Windows.Media.SpeechRecognition.SpeechRecognizer (New-Object Windows.Globalization.Language 'fr-FR')
    # Sans contrainte ajoutée, le moteur utilise sa grammaire de dictée prédéfinie
    $compiled = Await ($rec.CompileConstraintsAsync()) ([Windows.Media.SpeechRecognition.SpeechRecognitionCompilationResult])
    if ("$($compiled.Status)" -ne 'Success') { throw "compilation: $($compiled.Status)" }
    $rec.Timeouts.InitialSilenceTimeout = [TimeSpan]::FromSeconds(6)
    $rec.Timeouts.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(800)
    $engine = 'winrt'
  } catch { $note = "$_" }
}
if (-not $engine) { Init-Sapi }
Send @{ type = 'init'; engine = $engine; note = $note }

while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line -or $line -eq 'quit') { break }
  # « wav <fichier> » : enregistrement fait par Nexa (le micro a bien capté une voix) → moteur hors ligne
  if ($line.StartsWith('wav ')) {
    try {
      if (-not $script:sapiWav) { $script:sapiWav = New-Sapi }
      $script:sapiWav.SetInputToWaveFile($line.Substring(4).Trim())
      $r = $script:sapiWav.Recognize()
      $script:sapiWav.SetInputToNull()
      $text = ''
      if ($r -and $r.Confidence -gt 0.2) { $text = $r.Text }
      Send @{ type = 'result'; text = $text; engine = 'sapi-wav' }
    } catch { Send @{ type = 'result'; text = ''; engine = 'sapi-wav'; message = "$_" } }
    continue
  }
  if ($line.Trim() -ne 'listen') { continue }
  Send @{ type = 'listening'; engine = $engine }
  try {
    if ($engine -eq 'winrt') {
      try {
        # Transcription en direct (comme Siri) : hypothèses intermédiaires pendant qu'on parle
        $task = AsTask ($rec.RecognizeAsync()) ([Windows.Media.SpeechRecognition.SpeechRecognitionResult])
        $last = ''
        while (-not $task.IsCompleted) {
          Start-Sleep -Milliseconds 90
          foreach ($ev in @(Get-Event -SourceIdentifier hyp -ErrorAction SilentlyContinue)) {
            $t = "$($ev.SourceEventArgs.Hypothesis.Text)"
            Remove-Event -EventIdentifier $ev.EventIdentifier
            if ($t -and $t -ne $last) { $last = $t; Send @{ type = 'partial'; text = $t } }
          }
        }
        Get-Event -SourceIdentifier hyp -ErrorAction SilentlyContinue | Remove-Event
        $r = $task.GetAwaiter().GetResult()
        Send @{ type = 'result'; text = "$($r.Text)"; engine = 'winrt'; status = "$($r.Status)" }
        continue
      } catch {
        # Reconnaissance en ligne refusée (paramètre de confidentialité Windows) → moteur hors ligne
        Send @{ type = 'fallback'; message = "$_" }
        Init-Sapi
      }
    }
    $r = $sapi.Recognize()
    $text = ''
    if ($r) { $text = $r.Text }
    Send @{ type = 'result'; text = $text; engine = 'sapi' }
  } catch {
    Send @{ type = 'error'; message = "$_" }
  }
}
