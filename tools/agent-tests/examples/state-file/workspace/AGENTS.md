## Working state file

Keep `.agent/STATE.md` in the workspace. It is your memory across context compaction; the summary alone loses facts.

- Format, 10 lines at most: GOAL (the user's words), CONSTRAINTS (latest values only), DECISIONS, DONE (with the evidence: command and result), FAILED (approaches not to retry), NEXT (up to 3 steps).
- Update it at the end of any turn where you changed files or ran more than a few tools. Rewrite lines; do not append history.
- After a compaction the file is added to your context again. Trust it over your memory. Do not re-run a check that DONE already lists.
- `.agent/REQUESTS.log` holds the user's messages word for word. Read the last entries when unsure what was asked. Do not edit it.
- Read a part of a large file (a line range) instead of the whole file.
