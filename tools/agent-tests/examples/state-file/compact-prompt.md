You are performing a CONTEXT CHECKPOINT COMPACTION. Write the handoff summary the next session will start from. Plain text, under 700 tokens, no thinking aloud, no tool calls. Use exactly these headings:

GOAL: the user's request in their own words.
CURRENT CONSTRAINTS: latest values only; if a value changed, give the new one and say it replaced the old.
DONE: each finished step with its evidence (command and result, file and line).
FAILED APPROACHES: what did not work and why. Do not retry these.
NEXT 3 STEPS: concrete, in order.
FILES TOUCHED: paths only.
OPEN QUESTIONS: anything the user has not answered.

If `.agent/STATE.md` exists, keep its content consistent with this summary. Write only the summary.
