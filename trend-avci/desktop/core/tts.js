'use strict';
// Seslendirme: Windows'un kendi sesleri (ücretsiz, çevrimdışı).
// Metin ve ayarlar komut satırına yazılmaz; dosya ve ortam değişkeni ile verilir (komut enjeksiyonu olmaz).
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');

const PS_COMMON = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.SpeechSynthesis.SpeechSynthesisStream, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime] | Out-Null
`;

const PS_VOICES = `${PS_COMMON}
$list = @([Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | ForEach-Object {
  @{ id = $_.Id; name = $_.DisplayName; lang = $_.Language; gender = $_.Gender.ToString() }
})
ConvertTo-Json -InputObject $list -Compress
`;

const PS_SPEAK = `${PS_COMMON}
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
$synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
$voice = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices | Where-Object { $_.Id -eq $env:TA_VOICE } | Select-Object -First 1
if ($voice) { $synth.Voice = $voice }
$synth.Options.SpeakingRate = [double]::Parse($env:TA_RATE, [System.Globalization.CultureInfo]::InvariantCulture)
$synth.Options.AudioPitch = [double]::Parse($env:TA_PITCH, [System.Globalization.CultureInfo]::InvariantCulture)
$text = [System.IO.File]::ReadAllText($env:TA_TEXT, [System.Text.Encoding]::UTF8)
$op = $synth.SynthesizeTextToStreamAsync($text)
$task = $asTask.MakeGenericMethod([Windows.Media.SpeechSynthesis.SpeechSynthesisStream]).Invoke($null, @($op))
$task.Wait(-1) | Out-Null
$in = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($task.Result)
$out = [System.IO.File]::Create($env:TA_OUT)
$in.CopyTo($out)
$out.Close()
$in.Close()
`;

const clamp = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);

function run(file, args, env) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { env, windowsHide: true, timeout: 90000, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(new Error(`Seslendirme başarısız: ${String(stderr || err.message).slice(0, 300)}`), { code: 'TTS' }));
      else resolve(stdout);
    });
  });
}

async function inTempDir(task) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-tts-'));
  try {
    return await task(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

class WindowsTts {
  constructor(systemRoot = process.env.SystemRoot || 'C:\\Windows') {
    this.ps = path.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    this.cache = null;
  }

  async script(dir, name, content, env) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, `\ufeff${content}`, { mode: 0o600 });
    return run(this.ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file], env);
  }

  async voices() {
    if (!this.cache) {
      const out = await inTempDir((dir) => this.script(dir, 'voices.ps1', PS_VOICES, process.env));
      this.cache = [].concat(JSON.parse(String(out).trim() || '[]'));
    }
    return this.cache;
  }

  async synthesize({ text, voice, rate, pitch }) {
    const known = (await this.voices()).find((v) => v.id === voice);
    return inTempDir(async (dir) => {
      const textFile = path.join(dir, 'text.txt');
      const outFile = path.join(dir, 'out.wav');
      fs.writeFileSync(textFile, text, { mode: 0o600 });
      await this.script(dir, 'speak.ps1', PS_SPEAK, {
        ...process.env,
        TA_TEXT: textFile,
        TA_OUT: outFile,
        TA_VOICE: known ? known.id : '',
        TA_RATE: String(clamp(rate, 0.5, 2, 1)),
        TA_PITCH: String(clamp(pitch, 0.5, 1.5, 1)),
      });
      return fs.readFileSync(outFile);
    });
  }
}

// Linux'ta geliştirme ve test için (espeak-ng kuruluysa).
class EspeakTts {
  async voices() {
    return ['tr', 'en-us', 'en-gb', 'de', 'fr-fr', 'es', 'ru', 'ar'].map((v) => ({ id: v, name: `eSpeak ${v}`, lang: v, gender: '' }));
  }

  async synthesize({ text, voice, rate, pitch }) {
    const known = (await this.voices()).find((v) => v.id === voice);
    return inTempDir(async (dir) => {
      const textFile = path.join(dir, 'text.txt');
      const outFile = path.join(dir, 'out.wav');
      fs.writeFileSync(textFile, text);
      await run('espeak-ng', [
        '-v', known ? known.id : 'tr',
        '-s', String(Math.round(160 * clamp(rate, 0.5, 2, 1))),
        '-p', String(Math.round(50 * clamp(pitch, 0.5, 1.5, 1))),
        '-f', textFile, '-w', outFile,
      ], process.env);
      return fs.readFileSync(outFile);
    });
  }
}

module.exports = { WindowsTts, EspeakTts, PS_SPEAK, PS_VOICES };
