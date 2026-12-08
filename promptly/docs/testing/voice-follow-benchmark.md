# Voice Follow benchmark (simulated), 2026-12-08

**What it is:** 50 simulated takes (25 English, 25 Hebrew scripts of 6–10 creator sentences, 40–150
words) under 11 conditions. A simulated speaker reads each script and a simulated streaming
recognizer turns the speech into text. The hypotheses go to the **real** `ScriptAligner` the way
`voiceFollowController` feeds it: partial results grow word by word, and a final result resets the
utterance.
- Code: `src/features/voice-follow/benchmark/` (harness + sentence banks, test-only).
- Guard: `src/features/voice-follow/__tests__/benchmark.test.ts` fails when a change makes following
  worse than the thresholds below the measured values. Print the table with
  `VF_BENCH_PRINT=1 npx jest benchmark`.

**What it is not:** a measurement of real speech or of a real recognizer.
- The error models are simple and seeded.
- It shows how the aligner behaves on known kinds of trouble. It says nothing about real latency or
  real recognizer accuracy, and nothing about Bluetooth or noise. Only the device test can show those
  (REQ-VT-1..4 in `docs/research/product-opportunities.md` are still unmeasured).

## Conditions
| Condition | What the speaker or recognizer does |
|---|---|
| clean | every word heard as written |
| asrErrors | 12% misheard (known confusions such as write→right, אתם→אתן, or one letter off), 8% missed, fillers ("um", "כאילו") |
| spelling | Hebrew full/defective spelling (a ו/י added or dropped); English UK/US and one-letter variants |
| adLibs | a short unrelated phrase after about a third of the sentences |
| riffs | off-script talk made of words from later in the script, scrambled. This is the hard case for false forward jumps |
| repeats | a stumble: the last 3–6 words said again. The prompter should stay put |
| restarts | back to the start of the previous sentence, reading on. The prompter should follow back |
| skips | one whole sentence left out. The prompter should catch up |
| pauses | utterances end more often (recognizer restarts) |
| numbers | digits in the script said as words ("25" → "twenty five", "15" → "חמש עשרה"), written by the recognizer as words or digits |
| combined | all of the above at milder rates |

## Measures
- **On the right line:** share of spoken words where the cursor is within 3 words of the speaker
  (about one line at 6 words a line).
- **False jumps ahead:** times the cursor goes more than a line (6 words) ahead of the speaker
  without the speaker having moved back, per 1,000 spoken words. This is REQ-VT-2.
- **Back on the line within:** 90th percentile of how many spoken words an off-line stretch lasts.
- **Followed to the end:** share of takes where the cursor reaches the last 3 words.

## Results after this change
| Language | Condition | On the right line | False jumps / 1,000 words | Back within (p90) | Time more than a line ahead | Followed to the end |
|---|---|---|---|---|---|---|
| en | clean | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| en | asrErrors | 99.8% | 0.0 | 2 | 0.0% | 100.0% |
| en | spelling | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| en | adLibs | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| en | riffs | 97.0% | 2.5 | 8 | 1.1% | 100.0% |
| en | repeats | 99.9% | 0.0 | 3 | 0.0% | 100.0% |
| en | restarts | 94.5% | 0.0 | 7 | 3.5% | 100.0% |
| en | skips | 94.9% | 0.0 | 6 | 0.0% | 100.0% |
| en | pauses | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| en | numbers | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| en | combined | 90.8% | 1.5 | 7 | 4.0% | 100.0% |
| he | clean | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| he | asrErrors | 99.9% | 0.0 | 1 | 0.0% | 100.0% |
| he | spelling | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| he | adLibs | 99.7% | 0.0 | 5 | 0.0% | 100.0% |
| he | riffs | 96.1% | 3.0 | 7 | 1.2% | 100.0% |
| he | repeats | 99.8% | 0.0 | 3 | 0.0% | 100.0% |
| he | restarts | 93.5% | 0.0 | 9 | 4.9% | 100.0% |
| he | skips | 94.2% | 0.0 | 5 | 0.0% | 100.0% |
| he | pauses | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| he | numbers | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| he | combined | 89.2% | 1.3 | 9 | 4.2% | 100.0% |

## What the benchmark found and what changed
1. **False steps ahead on off-script talk: fixed.**
   - **Before:** Hebrew riffs had 5.4 false jumps per 1,000 words and 93.2% on the line;
     Hebrew combined had 2.6.
   - **Cause:** the alignment tail contains words the speaker already said, right before the cursor.
     They counted as evidence for a new step, so one matching word in off-script talk could move the
     prompter up to 6 words ahead.
   - **Fix (`aligner.ts`, `decide`):** a step longer than the words just spoken (with one missed word
     allowed) needs two matched words **after** the cursor. The last word of the script is exempt,
     because nothing can confirm it afterwards; without the exemption one Hebrew take stopped 4 words
     short.
   - **After:** Hebrew riffs 3.0 per 1,000 and 96.1% on the line; Hebrew combined 1.3; English riffs
     2.5 (unchanged) and 97.0% on the line. Unit test: "does not step ahead on one coincidental word in
     off-script talk". It fails on the old code.
2. **Hebrew numbers and two-word numbers: added.**
   - **What:** `text.ts` reads Hebrew number words in both genders and spellings, and merges
     two-word numbers into one token ("twenty five", "עשרים וחמש", "חמש עשרה", "שנים עשר"), so they
     match "25" or "15" in the script.
   - **Kept literal:** "שני" and "שנים" (also "second", "years") count as numbers only inside a
     compound.
   - **Captions:** caption correction keeps one token per written word (`mergeNumbers: false`),
     because it matches recognized words one to one.
   - **Effect on following:** small. The aligner already tolerates one unmatched word, so the
     numbers condition was at 100% before and after. The benefit is when a whole phrase is numbers.
3. **Tried and not adopted:**
   - **Fewer matches to go back** (5 → 4): restart recovery improved from 9 to 6 words in Hebrew.
     Not adopted: on real speech the risk is jumping back on a repeated phrase, and the simulation
     cannot weigh that.
   - **Longer tail (10 words):** no gain.
   - **Stricter word similarity (0.75):** no change.
   - **"Content words only" as evidence:** fewer false jumps, but slower to recover after a skip.
     Not adopted.

## Known limits
- No timing: words arrive the instant they are spoken. Real recognizers lag 0.3–1 s and revise
  partial results.
- The sentence banks are small (40 sentences per language). Scripts share sentences, and real scripts
  vary more.
- The riff model draws words from the next 60 script words. Some of its "false jumps" are a speaker
  reading ahead by accident. Treat the riff number as an upper bound.
