# Accuracy

What local-voice gets right and wrong, measured on its own small test set, and what published research says about real Arabic speech.

## Read this first

- The test set is **synthesized speech**: 16 invented clips spoken by Piper voices (`ar_JO-kareem-medium` for Arabic, `en_US-ljspeech-medium` for English). There are no recordings of real people. The English voice's training data ([LJ Speech](https://keithito.com/LJ-Speech-Dataset/)) is public domain. The Arabic voice's model card does not state the licence of its training data, so check it before you reuse these clips in a product. Piper gives slightly different audio on each run: the Arabic clips come from the first build of the set, and the two English clips from a second build with the new voice. A clear computer voice in a quiet room is the **best case**; real meetings have several speakers, cross-talk, accents, echo and dialect.
- The "Levantine" and "Gulf" clips use dialect **words**, but the voice reads them the way they are written. They show how Whisper spells dialect words, not how it hears dialect speech.
- The Jordanian Piper voice pronounces ج in a way Whisper often hears as ش (الاجتماع → الاشتماع), mostly with the small models. That is a property of the voice, not of people from Jordan.
- For real dialect speech, see [Published results](#published-results-real-speech) below.

## How it is measured

`local-voice bench testset/audio` transcribes every `name.wav` and compares it with `name.gt.txt`:

- **CER** and **WER**: edit distance over characters and over words, divided by the length of the true text (same definition as in arabic-ocr).
- **Exact**: only spaces and direction marks are tidied.
- **Normalized**: also no punctuation, no diacritics or tatweel, one form of alef and yaa, Latin digits, lower case. This is the usual way speech recognition is scored, because speech has no punctuation. Most of the gap between exact and normalized is punctuation and hamza on alef (أ/ا).
- **Silence clip**: 8 seconds of very quiet noise and no speech; the number is how many words the engine wrote anyway.

## Measured results (2026-12-11, after the review changes)

Machine: Windows 11, x64 CPU only (no GPU), Node.js 24.16. Engine: whisper.cpp **1.9.6**, official Windows build `whisper-bin-x64.zip` (release `b5907`). Models from [huggingface.co/ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp), SHA-1 checked against the [whisper.cpp model list](https://github.com/ggml-org/whisper.cpp/blob/master/models/README.md): `ggml-base.bin` (142 MiB), `ggml-small.bin` (466 MiB), `ggml-large-v3-turbo-q5_0.bin` (547 MiB). Test audio made with Piper **1.9.0** (`piper-tts` from the [official release](https://github.com/OHF-Voice/piper1-gpl/releases/tag/v1.9.0)). Default cleaning (loop removal on, digits kept).

Word error rate in %, normalized, `--lang auto`, per group of clips (lower is better). Each cell gives two figures: the mean of the per-clip error rates / the pooled rate (all word errors of the group divided by all its words). Groups of one clip have one value.

| Group | base | small | large-v3-turbo-q5_0 |
|---|---:|---:|---:|
| MSA, clean (01-06) | 24.3 / 24.1 | 4.8 / 4.8 | 1.5 / 1.2 |
| Levantine wording (07-08) | 42.1 / 47.1 | 19.3 / 17.6 | 7.2 / 5.9 |
| Gulf wording (09-10) | 50.0 / 50.0 | 28.6 / 28.6 | 7.2 / 7.1 |
| English (11-12) | 3.5 / 4.0 | 3.5 / 4.0 | 3.5 / 4.0 |
| MSA with noise 10 dB below the speech (13) | 16.7 | 8.3 | 0.0 |
| MSA, faster speech (14) | 8.3 | 8.3 | 8.3 |
| Short meeting, 4 sentences with pauses (16) | 26.7 | 16.7 | 6.7 |

All 15 speech clips together (148.6 s of audio), `--lang auto` (the default), pooled:

| | base | small | large-v3-turbo-q5_0 |
|---|---:|---:|---:|
| **WER / CER %, normalized** | **24.4 / 5.8** | **9.8 / 2.0** | **3.6 / 0.9** |
| WER / CER %, exact | 30.6 / 7.4 | 22.3 / 4.2 | 21.2 / 7.9 |
| Words invented on the silence clip | 0 | 1 (`ᕗ`) | 0 |

The exact figures count letter case: large-v3-turbo wrote English clip 12 in capitals (`PLEASE SEND THE UPDATED BUDGET ...`), which is right after normalization and wrong letter by letter.

The same with `--lang ar`, pooled:

| | base | small | large-v3-turbo-q5_0 |
|---|---:|---:|---:|
| WER / CER %, normalized | 37.3 / 17.8 | 16.1 / 7.5 | 9.3 / 6.8 |
| English clips, WER % normalized (mean / pooled) | 104.5 / 104.0 | 58.1 / 52.0 | 53.5 / 48.0 |
| Words invented on the silence clip | 3 (`وقالت بشكل مرحباً`) | 5 (`سلام عليكم ورحمة الله وبركاته.`) | 3 (`ترجمة نانسي قنقر`) |

The Arabic clips give the same results with `auto` and `ar` (the language was always detected as Arabic). The difference is on English and silence: with `--lang ar`, Whisper turned English clips into invented Arabic sentences (both with base, one of the two with small and large-v3-turbo, which wrote only `ترجمة نانسي قنقر` for clip 12) and wrote whole phrases on silence, including the subtitle credit `ترجمة نانسي قنقر` that it learned from subtitled videos. That is why the default is `auto`. Use `--lang ar` only for recordings that are entirely Arabic speech.

**Time.** whisper.cpp always works on 30-second windows, so a 5-second clip costs about as much as a 30-second one, and every file loads the model again. On this CPU one short clip took about 3 s with base, 9-13 s with small and 20-40 s with large-v3-turbo-q5_0 (the runs shared the machine with other work, so take these as rough). Long recordings are far cheaper per minute than these short clips; a GPU build of whisper.cpp is much faster.

**Loops and silence.** The silence numbers above are with the rule that drops segments with no letter or digit, added after the first run showed large-v3-turbo writing a lone `.` on silence. Cleaning cannot catch invented words that look like real ones; here only `--lang auto` avoided them.

## What the errors were

- **Exact vs normalized.** Most exact errors are punctuation (Whisper adds or drops commas and question marks) and hamza: `أنتهينا` for `انتهينا`, `أرتفعت` for `ارتفعت`.
- **Names.** `سلمى` became `سلم` (all models) and `سلمة` once. `--prompt "سلمى"` did not fix it with large-v3-turbo, and on clip 04 it made Whisper add a repeated word at the end, so test a prompt on your own recordings before relying on it.
- **The Piper voice.** `ج` heard as `ش` (`الاشتماع`), and the final `ر` of `آذار` lost in fast speech (`آذا`, `آذى`).
- **Dialect wording.** `خلينا` became `فلينا` with every model; `وش رايكم` became `وشراك ومناخ` (base), `وشراكم` (small) and `وش رائكم` (turbo).

## Recommended model

`ggml-large-v3-turbo-q5_0.bin` (547 MiB): clearly the most accurate here, and less than half the size of large-v3. Use `ggml-small.bin` on slow computers, and check the result. `base` is not good enough for Arabic.

## Published results (real speech)

Our clips cannot measure real dialect speech. Published zero-shot results for real Arabic speech, word error rate % (lower is better):

| Data set | What it is | large-v3 | large-v3-turbo | small | Source |
|---|---|---:|---:|---:|---|
| Casablanca, Jordan | TV series, Jordanian | 48.4 | - | - | [Talafha et al., EMNLP 2024](https://arxiv.org/abs/2410.04527), table 3 |
| Casablanca, Palestine | TV series, Palestinian | 58.0 | - | - | same |
| Casablanca, UAE | TV series, Emirati | 62.3 | - | - | same |
| Casablanca, Egypt | TV series, Egyptian | 59.1 | - | - | same |
| SADA | Saudi TV, mostly Gulf | 56.0 | 60.4 | 87.3 | [Wang et al., Open Universal Arabic ASR Leaderboard](https://arxiv.org/abs/2412.13788), table 1 |
| Common Voice 18 | Read sentences, mostly MSA | 17.8 | 25.7 | 41.8 | same |
| MGB-2 | Al Jazeera broadcasts | 16.3 | 17.8 | 40.7 | same |

Casablanca numbers are before text normalization; with normalization they fall to 39.7 (Jordan), 50.2 (Palestine), 52.9 (UAE) and 49.0 (Egypt). In short: for Levantine, Gulf or Egyptian meetings, expect around one word in two to be wrong even with the largest Whisper model. Use the transcript as a draft to correct, not as a record.

## Rebuild and re-measure

```bash
pip install piper-tts==1.9.0
# download ar_JO-kareem-medium.onnx and en_US-ljspeech-medium.onnx (with their .onnx.json files) from huggingface.co/rhasspy/piper-voices
node testset/make-testset.mjs --piper piper --ar-voice ar_JO-kareem-medium.onnx --en-voice en_US-ljspeech-medium.onnx
local-voice bench testset/audio --model ggml-large-v3-turbo-q5_0.bin
```

Piper output can change slightly between versions, so a rebuilt set can give slightly different numbers.
