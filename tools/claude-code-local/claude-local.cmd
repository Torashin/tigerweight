@echo off
rem Claude Code on a local model. Takes the same options as claude.
setlocal
for /f "tokens=1 delims==" %%v in ('set CLAUDE 2^>nul') do set "%%v="
for /f "tokens=1 delims==" %%v in ('set ANTHROPIC 2^>nul') do set "%%v="
set "CLAUDE_CONFIG_DIR=%USERPROFILE%\.claude-local"
claude %*
