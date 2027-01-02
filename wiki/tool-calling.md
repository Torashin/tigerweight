# Tool calling

**If a model finds a tool and then doesn't use it, look at what the server puts in the prompt before you blame the model.** With Qwen4 in Strata, the found tools never reached the list it is allowed to call from.

*Tested with: Strata 0.2.31 to 0.2.49 and Codex 0.177.3 to 0.177.4, 12 December 2026 to 1 January 2027. The newest Codex run has no version recorded. Newer versions may behave differently. [All versions](versions.md).*

A tool is something the model can ask a program to do, such as open a web page or run a command. MCP is a common way to plug tools in. The agent, such as Codex, sends the model a list of tools, and the model writes a request to use one.

## Found tools that are never used

**Symptom.** Codex hides most MCP tools behind a search, to keep the prompt short. Qwen4 searched and got the right tool back. Then it ran a pointless shell command such as `echo placeholder`, or fetched the page with `curl`.

**Cause.** Strata wrote the found tools as text inside the search result. Qwen4 only calls tools that are in the formal list at the top of its prompt. Its reasoning said so: the function list "only includes the listed functions". Inkling read the same results without trouble.

**Fix.** [A change in my fork](https://github.com/Torashin/Strata/commit/467a9d6a9d02f5ebb30a22d6f4d50965154a6056) adds found tools to the formal list for Qwen4. On 2 January 2027 I sent it to Strata as [pull request 13329](https://github.com/Niko1221/Strata/pull/13329). Until that is accepted, you need the fork or the way round it below.

| Test | Without the fix | With it |
|---|---|---|
| Six browser jobs, 15 December, Strata 0.2.31 | 10 of 12.5 in 13 min | 11.5 of 12.5 in about 2 min |
| Five desktop jobs, 20 December, Strata 0.2.34 and then 0.2.35 | 3.5 of 8.5 | 8.5 of 8.5 |
| One browser job, four times, 1 January, Strata 0.2.49 | 1 of 4 | 4 of 4 |

The December rows are single runs. The January row had this fix only. I ran it earlier with the small retry fix from the next section as well, and got the same scores. The retry fix alone scored 0 of 2. The fault isn't constant: sometimes the model got there by chance.

The cost is that the prompt cache restarts once after each new search, so that turn is slower.

**Updates undo it.** On 20 December a Strata update replaced the patched files and the fault came back the same day. Strata 0.2.49 still has the fault. After every update, ask the model to use a tool it has to search for.

**Without the fix,** the simplest way round it is to let Codex list the tools instead of searching. In my setup the switch was `supports_search_tool` in Codex's model catalogue file. Then add only the tools you need, because every one takes up context. The next section but one has the figures.

## Tool requests that arrive as plain text

**Symptom.** The answer contains raw text such as `<tool_call>` and nothing happens.

**Cause.** The model made a small mistake in the format. Strata has a setting to retry, `tool_markup_retry`, but it did nothing for Qwen4 up to version 0.2.35. The code turned it on only when the model family was unknown. Strata 0.2.37 fixed that, using [pull request 9089](https://github.com/Niko1221/Strata/pull/9089) by another contributor.

**Fix.** Use Strata 0.2.37 or newer. One small difference is left in 0.2.49: the retry opens with an empty thinking block that has extra blank lines, which isn't how Qwen4's own prompt format writes it. [A change in my fork](https://github.com/Torashin/Strata/commit/ce66ac67c42c00e8f4eba2c093e96f557292dd75) corrects that, and I have sent it to Strata as [pull request 13330](https://github.com/Niko1221/Strata/pull/13330). Another contributor had suggested the same change before, in [9800](https://github.com/Niko1221/Strata/pull/9800). Its own tests pass, and normal tool calls still work. I haven't yet seen a real mistake trigger the retry, so it isn't proven in use.

A related one with Inkling: calls to tools found by search came back as text. They worked after I changed three things together: `undeclared_tool_calls` set to `"call"`, `tool_markup_retry` turned on, and the tool added to the allowed list. I don't know which one mattered.

## Tool lists fill the prompt

Every tool description uses context, the amount of text the model can hold. On 13 December my chats started at 38,000 to 47,000 tokens, before I had typed anything. That was most of the 48K context I used that week, and the model had to read it all first.

Three changes brought it down:

1. **Search for tools instead of listing them.** The model gets one search tool, and sees the full description of another tool only when it looks for it. After this, chats in T3 Code mostly started at 7,000 to 9,000 tokens. Two started at about 22,700, and I never found out why.
2. **Shorten the built-in instructions.** Codex was sending 17,793 characters of its own instructions, written for a different model. I replaced them with about 1,000. They are about 2,100 now.
3. **Turn off cloud apps** that a local model doesn't need.

Codex by itself now starts at about 3,400 tokens.

**This also ended the long wait before the first answer in every new chat.** The model has to read everything it is sent before it can reply. I didn't time the difference.

The first two are set in Codex's model catalogue, a JSON file that describes each model: `supports_search_tool` and `base_instructions`. Point to your own copy with `model_catalog_json` in `config.toml`. In Claude Code, set `ENABLE_TOOL_SEARCH` to `"true"`. My [Claude Code settings](../tools/claude-code-local/README.md) already do.

**Skills work the same way.** A skill is a file of instructions for one kind of job. A good agent lists only its name and a line about it, and reads the rest when it is needed. In Codex I turned that list off for the local model. In Claude Code, Qwen4 found, loaded and followed a test skill when it needed it.

These are the figures behind the choice, from the first request of a chat in Codex 0.177.4. A token is about three-quarters of a word.

| Setup | Tokens in the first request |
|---|---|
| Four MCP servers behind search | 4,395 |
| No MCP servers | 4,384 |
| Four MCP servers, search off | 39,300 |
| Same, with Codex's cloud apps on | 172,000 |

The browser server alone has about 25 tools and made up most of it.

**So with several servers, keep the search on and fix the fault above.** With one or two small ones, a full list is fine. If you never use Codex's cloud apps, set `features.apps=false`. That cut the starting prompt from about 5,000 to 3,400 tokens.

Other agents start higher. Claude Code used about 12,000 tokens, and OpenClaw about 33,000 in my setup before I cut its tools down.

## Sub-agents with no tools in OpenCode

On 12 December I asked Inkling, through OpenCode, to review a project. It started four sub-agents. Each wrote one line such as "Let me start by exploring" and stopped.

Their requests contained no tools at all. The app that launched OpenCode had set permissions to "deny everything, then ask". It looks as if OpenCode took "deny" as "remove the tool" for sub-agents. With full access, or in plain OpenCode, sub-agents had their tools. I didn't rerun the original review to confirm the fix.

## Tool names and arguments change

- The Playwright browser server renamed an argument from `ref` to `target`. My test marked good calls as faults until I noticed.
- Its `browser_evaluate` tool wants `function`, not `expression`.
- MCP changes usually need the app restarted, not just a new chat.

## What to do

1. Test each tool on its own with one simple request, such as "open example.com and tell me the title".
2. Check that the tool was called. A model can answer correctly by another route.
3. If a tool is found but not called, log the request the server sends to the model and look for the tool in its list.
4. Repeat step 1 after every update.

## What this doesn't show

- I tested these faults with Qwen4 and Inkling only.
- The raw record of the 13-minute browser run wasn't kept.
- Later versions of Strata, Codex and OpenCode may differ.
