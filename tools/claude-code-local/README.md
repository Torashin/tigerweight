# Claude Code on a local model

Runs [Claude Code](https://claude.com/claude-code) on your own model. It uses its own settings folder, so your normal Claude Code setup stays as it is. No Claude account is used for the model.

You need Claude Code installed, and Strata or the [router](../router/README.md) running.

## Set it up

1. Open `settings.json` in this folder in Notepad. Replace every `my-coding-model` with the name of your model.
2. Check `ANTHROPIC_BASE_URL`. It is set to the router's address. For Strata by itself, use the address on its Serving page, without `/v1`.
3. If your context isn't 128K, change `CLAUDE_CODE_MAX_CONTEXT_TOKENS`.
4. Make a folder called `.claude-local` in your user folder (`%USERPROFILE%`). Copy `settings.json` and the `commands` folder into it.
5. Copy `claude-local.cmd` to a folder on your PATH, such as `%APPDATA%\npm`.
6. Open a terminal in a project folder and run `claude-local`. It takes the same options as `claude`.

With the router, `/local-status`, `/local-reload` and `/local-unload` show, restart and unload the model. Turn on `ROUTER_CHAT_COMMANDS` for that.

## Good to know

- **There is no sandbox on Windows.** Claude Code asks before it runs a command. Leave that on.
- **Its own web search is switched off,** because it needs Anthropic's servers. Add a search MCP server if you want one.
- **Helpers (sub-agents) are switched off,** because one graphics card serves one at a time here. Taking turns works, but [serving several at once in Strata was slower](../../wiki/settings-tried.md#several-agents-at-once).
- **It starts with 10,500 to 12,000 tokens of prompt,** against 3,400 for Codex in my setup.
- You may see an "unrecognized model" notice. That is expected with a local model name.

This is a shorter version of the setup I use. I tested it with a stand-in server, and my own version with Qwen4 in Claude Code 2.1.356. Long chats, summaries and desktop work all went well there. It [got the same marks as Codex but usually took longer](../../wiki/engines-and-apps.md#codex-or-claude-code).
