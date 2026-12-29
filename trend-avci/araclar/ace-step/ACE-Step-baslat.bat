@echo off
REM ACE-Step for GTX 1070 / 8 GB RAM. Only reachable from this computer. Close this window to stop it.
set PYTHONUNBUFFERED=1
set PYTHONIOENCODING=utf-8
set HF_HUB_OFFLINE=1
set HF_HUB_DISABLE_TELEMETRY=1
set ACESTEP_INIT_LLM=false
set ACESTEP_CONFIG_PATH=acestep-v15-turbo
set ACESTEP_OFFLOAD_TO_CPU=false
set ACESTEP_USE_FLASH_ATTENTION=false
set ACESTEP_VAE_DECODE_CHUNK_SIZE=64
cd /d "%~dp0ACE-Step-1.5"
python_embeded\python.exe "%~dp0baslat.py"
if not defined ACESTEP_NOPAUSE pause
