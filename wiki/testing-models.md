# Testing models

**The same model with the same settings finished the same job in 27 minutes once and 73 minutes another time.** Before you believe that a change helped, find out how much your results move when nothing changes.

*Tested with: Strata 0.2.31 to 0.2.35 and Codex 0.177.4, 15 to 21 December 2026. Newer versions may behave differently. [All versions](versions.md).*

## How I tested

The agent tests went through the coding agent I use every day, because agents and models fail in ways a plain chat doesn't show.

| Test | What it is | How it's marked |
|---|---|---|
| Long coding | 16 turns building a small program, with changing requirements | 39 automatic checks |
| Long research | 15 turns planning a trip, with new limits added | Automatic, 25.5 points |
| Long office task | 16 turns drafting and correcting two documents | Automatic, 33 points |
| Browser | 6 jobs on a local test site | From the site's own log, 12.5 points |
| Shell and files | 8 small jobs | Automatic |
| Desktop | 5 jobs in real Windows programs | Automatic, 8.5 points |
| Everyday questions | 30 written questions | Two AI graders, model names hidden |
| Unseen questions | 20 more, never used for tuning | Same |

In the long tests, the agent sometimes has to summarise the chat to make room. After each summary the test asks what the goal is, what is done and what is left. A model can write good code and still lose the thread.

I also ran a small cloud model, Claude Haiku, through the same tests. It showed that they could be passed: 37 of 39 on long coding and full marks on research, office and browser. If a good cloud model fails a check, suspect the check.

The scripts are in [agent-tests](../tools/agent-tests/README.md).

## How the tests misled me

### Results that moved by themselves

- Long coding took 27 and 73 minutes with settings that had the same effect. The difference was how often the model stopped to think or summarise.
- One build's two everyday scores differed by up to 3.5 of 30. Unseen scores differed by 4 or more of 20.
- The two graders disagreed on 4 to 9 of 60 answers.
- A stricter grader gave lower scores to answers of the same quality, so I can't compare scores from different graders.

### Something else changed during the test

- RAM became free halfway through a memory test, and later rows looked better than earlier ones. I caught it only because I repeated the first setting at the end.
- Early speed tests ran on an overfull card, so their percentages can't be trusted. See [Graphics memory spill](graphics-memory-spill.md).
- A graphics driver installed itself in the middle of a speed run and stopped it.

### The test was wrong

- A sum was marked wrong because the answer said "£17.32" and the checker expected a bare number.
- A tool renamed one of its arguments. My test then counted good calls as faults, for the cloud model too.
- Every desktop action was counted as an invalid call, 76 in one run, because the test didn't know those tools.
- Windows' sandbox refused every shell command, at about 50 seconds each. It looked like a slow, clumsy model.
- Notepad reopened files from the last run and blocked the next.
- Token counts came out about three times too high, because the agent reports a running total when a chat continues.
- My "128K context" test kept an old 40K limit in the agent. It measured nothing about 128K.
- An expired login made the grader fail every request for a while.
- The office test looked for "noon", the old start time, and found it in "after**noon**". It also marked "replaces bouncy castle" as out of date. Seven saved results lost a point or two they had earned. I fixed this on 2 January 2027 and marked every saved run again.
- Long coding has a check for at least four test files, which the job never asks for. No run has passed it, so **38 of 39 is really full marks**. I've left it in so that old and new scores still compare.

### The model got through by another route

- With browser tools broken, the model still scored 10 of 12.5 by fetching pages with `curl`. The score looked fine and the tools didn't work.
- One model said it had verified its work, and the file couldn't be opened.
- In one coding test, Qwen4 stopped a program by name. The name also matched its own agent, so it ended its own run.

### The test was too easy

Six setups each scored 16 of 17 on one early set. That said nothing about which was better.

### Tuning to the test

An instruction tuned on the everyday questions raised that score by 5 points and lowered the unseen score by 1. More in [Instructions and thinking](instructions-and-thinking.md).

## Rules I'd follow now

1. **Run the starting setup twice** before you change anything. The gap between those two is your noise.
2. **Change one thing at a time.**
3. **Repeat the starting setup at the end.** If it has moved, something else changed.
4. **Write down free RAM, graphics memory used and writing speed for every run.** They explained more of my odd results than anything else.
5. **Keep some questions you never tune on.**
6. **Run a strong model through the test too.**
7. **Read the transcript of every failure,** and of a few passes.
8. **Check that the tool was used,** not only that the answer was right.
9. **Keep the raw files.** I lost the logs of some early tests and can no longer check them.
10. **Say how many runs a number comes from.**

## What this doesn't show

- My tests reflect what I use a model for. Yours should reflect your work.
- Two runs per setup are enough to find a big failure. They aren't enough to rank close models.
- AI graders can share the same blind spots. I didn't check all their marks by hand.
