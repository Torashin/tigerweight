# Load test

Loads one of your Strata profiles, asks it three short questions and one long one, and records the speed. Change one setting at a time to see what it does on your PC.

Your own profile isn't edited. The test makes a temporary copy, and removes it from Strata's list when it finishes.

## Before you start

Unload any model that is already loaded, or there won't be room for the test. The test uses port 8097, so it doesn't clash with the usual one.

## Use it

In a terminal in this folder:

```
node load-test.mjs --profile my-profile --label start
node load-test.mjs --profile my-profile --label more-ram --env STRATA_RAM_KEEP_GIB=3
node load-test.mjs --profile my-profile --label short-context --arg=--max-context=49152
node load-test.mjs --profile my-profile --label start-again
```

- `--profile` is the name of a file in `%APPDATA%\Strata\profiles`, without `.json`.
- `--env` changes a value in the profile's `env` section. You can use it more than once.
- `--arg` changes an engine setting that the profile already has. Keep the `=` after `--arg`.

Always finish by repeating the first test. If its speed has moved, something else on the PC changed. That is how I found that [RAM decides the speed](../../wiki/ram-decides-speed.md).

Results are added to `results.jsonl`, one line per load. Each line has the free RAM Windows showed before loading, the speeds, and what the engine logged about its use of memory.

Save your work before you test a low RAM setting. If RAM runs out, Windows can slow to a crawl or close programs.

## Limits

- This is a simpler version of the script I used, and it asks a different long question. Its figures aren't exactly comparable with those in the wiki.
- I have run this version only with a stand-in for Strata.
