# The test data

One file for each test. The numbers belong to the versions shown, so don't mix files when you compare speeds. All are from an RX 9060 XT 16 GB with 32 GB of RAM on Windows 11, and all used Qwen4 35B.

| File | Date | Software | Model version | Explained in |
|---|---|---|---|---|
| [codex-or-claude-code.csv](codex-or-claude-code.csv) | 2 January 2027 | Strata 0.2.49, engine 0.1.101, DFlash2; Codex 0.180.0; Claude Code 2.1.356 | IQ3_S | [Codex or Claude Code?](../engines-and-apps.md#codex-or-claude-code) |
| [chunk-test.csv](chunk-test.csv) | 1 to 2 January 2027 | Strata 0.2.49, engine 0.1.101, DFlash2 | IQ3_S | [Prompt chunk size](../settings-tried.md#prompt-chunk-size) |
| [parallel-agents-test.csv](parallel-agents-test.csv) | 2 January 2027 | Strata 0.2.49, engine 0.1.101, DFlash2; Brilliance 2026.12.31, DFlash2 | IQ3_S; IQ4R-V4 | [Several agents at once](../settings-tried.md#several-agents-at-once) |
| [engine-test.csv](engine-test.csv) | 1 to 2 January 2027 | Strata 0.2.49 with engine 0.1.101; Brilliance 2026.12.31; Caldera 0.7.3 | IQ3_S; IQ4R-V4; STQ 3.0-bit | [Brilliance and Caldera](../engines-and-apps.md#brilliance-and-caldera) |
| [drafter-test.csv](drafter-test.csv) | 1 January 2027 | Strata 0.2.49, engines 0.1.85 and 0.1.101 | IQ3_S | [DFlash2 or MTP](../settings-tried.md#dflash2-or-mtp-for-qwen4) |
| [ram-script-test.csv](ram-script-test.csv) | 1 January 2027 | Strata 0.2.48, engine 0.1.85, MTP | IQ3_S | [The script on a full PC](../ram-decides-speed.md#does-the-script-help-on-a-full-pc) |
| [ram-test.csv](ram-test.csv) | 20 December 2026 | Strata 0.2.35, engine 0.1.85, MTP | IQ3_S | [RAM decides the speed](../ram-decides-speed.md#the-test) |

Versions for every other test are in [What was tested with what](../versions.md).
