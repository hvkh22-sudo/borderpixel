# Voice Follow benchmark (simulated), 2026-12-08, extended to seven languages 2026-12-13

**What it is:** 175 simulated takes (25 scripts of 6–10 creator sentences, 40–150 words, in each of
English, Hebrew, Spanish, Portuguese, French, German and Arabic) under 11 conditions. A simulated speaker reads each script and a simulated streaming
recognizer turns the speech into text. The hypotheses go to the **real** `ScriptAligner` the way
`voiceFollowController` feeds it: partial results grow word by word, and a final result resets the
utterance.
- Code: `src/features/voice-follow/benchmark/` (harness, sentence banks, and `guard.ts` with the
  checks and per-language thresholds; test-only).
- Guard: `src/features/voice-follow/__tests__/benchmark.test.ts` (en, he) and
  `benchmarkLanguages.test.ts` (es, pt, fr, de, ar) fail when a change makes following worse than the
  thresholds below the measured values. Two files so Jest runs them in parallel. Print the table with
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
| asrErrors | 12% misheard (known confusions such as write→right, אתם→אתן, hola→ola, est→et, seid→seit, هذه→هذة, or one letter off), 8% missed, fillers ("um", "כאילו", "o sea", "euh", "äh", "يعني") |
| spelling | Hebrew full/defective spelling (a ו/י added or dropped); Arabic final ة/ه and ى/ي, or a long vowel dropped or added; German ß→ss and ä→ae; Spanish, Portuguese and French accents left off; English UK/US; otherwise one-letter variants |
| adLibs | a short unrelated phrase after about a third of the sentences |
| riffs | off-script talk made of words from later in the script, scrambled. This is the hard case for false forward jumps |
| repeats | a stumble: the last 3–6 words said again. The prompter should stay put |
| restarts | back to the start of the previous sentence, reading on. The prompter should follow back |
| skips | one whole sentence left out. The prompter should catch up |
| pauses | utterances end more often (recognizer restarts) |
| numbers | digits in the script said as words ("25" → "twenty five", "15" → "חמש עשרה", "quince", "fünfzehn", "خمس عشرة"), written by the recognizer as words or digits |
| combined | all of the above at milder rates |

## Measures
- **On the right line:** share of spoken words where the cursor is within 3 words of the speaker
  (about one line at 6 words a line).
- **False jumps ahead:** times the cursor goes more than a line (6 words) ahead of the speaker
  without the speaker having moved back, per 1,000 spoken words. This is REQ-VT-2.
- **Back on the line within:** 90th percentile of how many spoken words an off-line stretch lasts.
- **Followed to the end:** share of takes where the cursor reaches the last 3 words.

## Results in English and Hebrew (after the 2026-12-08 change)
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

## Results in Spanish, Portuguese, French, German and Arabic (2026-12-13)
Same harness, seeds and conditions; the English and Hebrew rows above came out identical after the
extension. Sentence banks: the same 40 creator lines in each language, written for the language
(Arabic in Modern Standard Arabic, addressed to the audience in the plural; numbers as Western digits; the Arabic hook line says 3 seconds where the others say 2, to avoid the dual form).

| Language | Condition | On the right line | False jumps / 1,000 words | Back within (p90) | Time more than a line ahead | Followed to the end |
|---|---|---|---|---|---|---|
| es | clean | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| es | asrErrors | 99.8% | 0.0 | 2 | 0.0% | 100.0% |
| es | spelling | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| es | adLibs | 99.7% | 0.5 | 7 | 0.1% | 100.0% |
| es | riffs | 98.2% | 1.5 | 8 | 0.5% | 100.0% |
| es | repeats | 99.9% | 0.0 | 2 | 0.0% | 100.0% |
| es | restarts | 91.9% | 0.0 | 8 | 6.1% | 100.0% |
| es | skips | 95.0% | 0.0 | 6 | 0.0% | 100.0% |
| es | pauses | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| es | numbers | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| es | combined | 91.6% | 1.7 | 9 | 3.8% | 100.0% |
| pt | clean | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| pt | asrErrors | 99.8% | 0.0 | 2 | 0.0% | 100.0% |
| pt | spelling | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| pt | adLibs | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| pt | riffs | 97.8% | 2.5 | 10 | 1.4% | 100.0% |
| pt | repeats | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| pt | restarts | 93.8% | 0.0 | 7 | 4.5% | 100.0% |
| pt | skips | 95.3% | 0.0 | 4 | 0.0% | 100.0% |
| pt | pauses | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| pt | numbers | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| pt | combined | 90.5% | 0.4 | 9 | 3.2% | 100.0% |
| fr | clean | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| fr | asrErrors | 99.9% | 0.0 | 1 | 0.0% | 100.0% |
| fr | spelling | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| fr | adLibs | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| fr | riffs | 97.8% | 1.9 | 8 | 0.6% | 100.0% |
| fr | repeats | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| fr | restarts | 94.5% | 0.0 | 7 | 4.2% | 100.0% |
| fr | skips | 95.2% | 0.0 | 5 | 0.0% | 100.0% |
| fr | pauses | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| fr | numbers | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| fr | combined | 91.5% | 1.5 | 8 | 3.8% | 100.0% |
| de | clean | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| de | asrErrors | 99.9% | 0.0 | 1 | 0.0% | 100.0% |
| de | spelling | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| de | adLibs | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| de | riffs | 97.5% | 2.5 | 8 | 0.8% | 100.0% |
| de | repeats | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| de | restarts | 92.5% | 0.0 | 7 | 4.8% | 100.0% |
| de | skips | 94.8% | 0.0 | 6 | 0.0% | 100.0% |
| de | pauses | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| de | numbers | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| de | combined | 92.3% | 0.8 | 8 | 3.3% | 100.0% |
| ar | clean | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| ar | asrErrors | 99.9% | 0.0 | 1 | 0.0% | 100.0% |
| ar | spelling | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| ar | adLibs | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| ar | riffs | 95.1% | 4.3 | 8 | 2.1% | 100.0% |
| ar | repeats | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| ar | restarts | 92.7% | 0.0 | 8 | 5.2% | 100.0% |
| ar | skips | 93.6% | 0.0 | 5 | 0.0% | 100.0% |
| ar | pauses | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| ar | numbers | 100.0% | 0.0 | 0 | 0.0% | 100.0% |
| ar | combined | 87.5% | 3.1 | 11 | 6.5% | 100.0% |

**What these show:**
- **Portuguese, French and German** measure within the English/Hebrew range on every condition, so they
  use the same thresholds.
- **Spanish:** one ad-lib ("me encanta esta parte") shares words with the script and causes 0.5 false
  jumps per 1,000 words; restarts are at 91.9% on the line (English 94.5%). Thresholds: ad-lib false
  jumps ≤ 1, restarts ≥ 90%.
- **Arabic is the weakest language here.** Riffs 95.1% on the line with 4.3 false jumps per 1,000 words
  (Hebrew 3.0), combined 87.5% with 3.1 (Hebrew 1.3). Likely cause: Arabic words carry their article
  and conjunction (الـ, و), so a scrambled later word is usually a unique match for one place in the
  script, where English riffs are full of "the" and "to" that match everywhere. As with the other
  languages, the riff model includes reading ahead by accident, so this is an upper bound. Thresholds:
  riffs ≥ 93% and ≤ 5 false jumps, combined ≥ 86% and ≤ 3.5. Worth a device check in Arabic before
  any claim about Arabic following.
- **Numbers stay at 100%** in all five, although `text.ts` reads number words only in English and
  Hebrew: "quince" does not match "15", but the aligner tolerates one unmatched word. A whole phrase of
  numbers in these languages would not be matched; the doc does not claim otherwise.

**Thresholds** live in `src/features/voice-follow/benchmark/guard.ts` (`THRESHOLDS`), a little below
these values, per language only where a language measured below the shared values.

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
- The sentence banks are small (40 sentences per language, the same lines in every language). Scripts
  share sentences, and real scripts vary more.
- The Spanish, Portuguese, French, German and Arabic banks and confusion sets were written for this
  benchmark, not checked by native speakers or taken from real recognizer output.
- The riff model draws words from the next 60 script words. Some of its "false jumps" are a speaker
  reading ahead by accident. Treat the riff number as an upper bound.
