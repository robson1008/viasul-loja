$ErrorActionPreference = "Continue"
$dir = $PSScriptRoot
Set-Location $dir

$cf = Join-Path $dir "ferramentas\cloudflared.exe"
if (-not (Test-Path $cf)) { $cf = Join-Path $env:LOCALAPPDATA "Temp\opencode\cf\cloudflared.exe" }
$log = Join-Path $dir "tunel.log"
$alvo = Join-Path $dir "LINK-PUBLICO.txt"
$registro = Join-Path $dir "execucao.log"
$marca = Join-Path $dir "tunel.atual.txt"

function Registrar($texto) {
  "$(Get-Date -Format 'dd/MM/yyyy HH:mm:ss') $texto" | Add-Content $registro -Encoding utf8
}

# --- servidor ---
function ServidorNoAr {
  try { return (Invoke-WebRequest -Uri "http://127.0.0.1:5173/api/catalogo" -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200 }
  catch { return $false }
}

if (-not (ServidorNoAr)) {
  Registrar "subindo servidor"
  Start-Process -FilePath "python" -ArgumentList "server.py" -WorkingDirectory $dir -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $dir "servidor.log") -RedirectStandardError (Join-Path $dir "servidor.err.log")
  for ($i = 0; $i -lt 10; $i++) {
    Start-Sleep -Seconds 2
    if (ServidorNoAr) { break }
  }
}

if (-not (ServidorNoAr)) { Registrar "servidor nao respondeu"; exit 1 }

# --- mantem o tunel vivo; reaproveita o endereco atual quando possivel ---
$rodando = Get-Process cloudflared -ErrorAction SilentlyContinue
if (-not $rodando) {
  if (Test-Path $log) { Remove-Item $log -Force }
  Start-Process -FilePath $cf -ArgumentList @("tunnel", "--url", "http://127.0.0.1:5173", "--no-autoupdate", "--logfile", $log) -WorkingDirectory $dir -WindowStyle Hidden

  $url = $null
  for ($i = 0; $i -lt 45; $i++) {
    Start-Sleep -Seconds 2
    if (Test-Path $log) {
      $achado = Select-String -Path $log -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" | Select-Object -First 1
      if ($achado) { $url = [regex]::Match($achado.Line, "https://[a-z0-9-]+\.trycloudflare\.com").Value; break }
    }
  }

  if (-not $url) { Registrar "sem link"; exit 1 }

  $url | Set-Content $marca -Encoding utf8
  @(
    "Link publico (Cloudflare Tunnel)",
    "Gerado em $(Get-Date -Format 'dd/MM/yyyy HH:mm')",
    "Site:   $url",
    "Painel: $url/admin",
    "",
    "Vale enquanto o PC estiver ligado. Ao reiniciar o PC, o link muda."
  ) | Set-Content $alvo -Encoding utf8
  Registrar "novo link $url"
  exit 0
}

Registrar "tunel ja ativo"
if ((Test-Path $marca) -and (Test-Path $alvo)) {
  $atual = (Get-Content $marca -Raw).Trim()
  if ($atual -and -not (Select-String -Path $alvo -Pattern ([regex]::Escape($atual)) -Quiet)) {
    @(
      "Link publico (Cloudflare Tunnel)",
      "Gerado em $(Get-Date -Format 'dd/MM/yyyy HH:mm')",
      "Site:   $atual",
      "Painel: $atual/admin",
      "",
      "Vale enquanto o PC estiver ligado. Ao reiniciar o PC, o link muda."
    ) | Set-Content $alvo -Encoding utf8
  }
}
