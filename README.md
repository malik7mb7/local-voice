# local-voice

Transcribe Arabic and English speech on your own machine with whisper.cpp: clean Arabic text, SRT and WebVTT subtitles, and measured accuracy. Audio never leaves the computer.

local-voice is a command-line tool and a small library for Node.js 22 or newer. It has no dependencies. It runs [whisper.cpp](https://github.com/ggml-org/whisper.cpp), the open-source speech recognizer, on your computer, and then turns its output into something you can use:

- **Text, JSON, SRT or WebVTT.** Plain text for notes, JSON with timed segments for your own programs, and subtitles that players show correctly from right to left.
- **Clean Arabic text.** Removes invisible direction marks, tidies spaces, drops the punctuation Whisper writes on silence, removes phrases it repeats in a loop, and converts digits.
- **Accuracy you can check.** Measures character and word error rates (CER and WER) on a folder of recordings with their true texts, including your own, and counts the words invented on silence.
- **Text to speech for test sets.** Reads text aloud into a WAV file with [Piper](https://github.com/OHF-Voice/piper1-gpl), so you can build test recordings without recording real people.
- **Private by design.** Nothing is uploaded and nothing is downloaded. The only network use is a whisper-server on the same machine, and other addresses, redirects and proxy setups are refused. See [Privacy](#privacy).

> **Status:** version 0.1.0. The package is not published to npm. Install it from GitHub (see [Install](#install)). The tests pass in CI on Ubuntu, macOS and Windows with Node.js 22 and 24, and one Linux job transcribes a clip with a real whisper.cpp build; ffmpeg, Piper and whisper-server are tested only with stand-ins (see [Limits](#limits)).

## Quick start

You need Node.js 22 or newer, the whisper.cpp program `whisper-cli` and a whisper.cpp model file (see [Install](#install)). With `whisper-cli` on your `PATH` (or its full path in `LOCAL_VOICE_WHISPER`):

```bash
git clone https://github.com/malik7mb7/local-voice.git
cd local-voice
node bin/local-voice.js doctor --model ggml-large-v3-turbo-q5_0.bin
node bin/local-voice.js transcribe testset/audio/16-msa-short-meeting.wav --model ggml-large-v3-turbo-q5_0.bin
```

```text
صباح الخير جميعاً، نبدأ الاجتماع الآن، على سلمة أن ترسل التقرير المالي إلى الإدارة قبل يوم الخميس، هل أنتهينا من مراجعة العقد الجديد مع الموريد؟
شكراً لكم، نلتقي الأسبوع القادم،
```

This is the real output for an invented four-sentence meeting, with its real mistakes: the name <span dir="rtl">سلمى</span> came out as <span dir="rtl">سلمة</span>, <span dir="rtl">انتهينا</span> got a hamza, and <span dir="rtl">المورد</span> became <span dir="rtl">الموريد</span>. Each line is one segment as Whisper split the speech. Always read a transcript before you rely on it.

To type `local-voice` instead of `node bin/local-voice.js`, run `npm link` once inside the folder. The rest of this README uses the short form.

## Install

### 1. Node.js

Install Node.js 22 or newer from [nodejs.org](https://nodejs.org). local-voice has no npm dependencies.

### 2. local-voice

local-voice is not on npm. Install it from GitHub in one of two ways:

```bash
# Option A: clone the repository and run it from the folder
git clone https://github.com/malik7mb7/local-voice.git
cd local-voice
node bin/local-voice.js --help

# Option B: install the local-voice command globally from GitHub
npm install -g github:malik7mb7/local-voice
local-voice --help
```

### 3. whisper.cpp

local-voice runs `whisper-cli` from [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT licence). It was tested with whisper.cpp 1.9.6.

**Windows**

1. Open the [whisper.cpp releases](https://github.com/ggml-org/whisper.cpp/releases). The version releases (such as `v1.9.6`) have no files; the ready-made programs are in the build release next to it (for 1.9.6, `b5907`).
2. Download `whisper-bin-x64.zip`. This is the CPU build. The same release also has CUDA builds for NVIDIA graphics cards.
3. Unzip it into a folder with a plain path, such as `C:\whisper`. The `Release` folder inside holds `whisper-cli.exe` and `whisper-server.exe`.
4. Tell local-voice where it is: pass `--whisper C:\whisper\Release\whisper-cli.exe`, set the `LOCAL_VOICE_WHISPER` environment variable to that path, or add the folder to `PATH`.

**Linux and macOS**

Build whisper.cpp from source, as its [README](https://github.com/ggml-org/whisper.cpp#quick-start) describes. You need Git, CMake and a C++ compiler.

```bash
git clone https://github.com/ggml-org/whisper.cpp.git
cd whisper.cpp
cmake -B build
cmake --build build -j --config Release
```

The program is then `build/bin/whisper-cli`. Pass its full path with `--whisper` or `LOCAL_VOICE_WHISPER`, or add `build/bin` to `PATH`. The automated checks build whisper.cpp 1.9.6 this way on Linux and transcribe one test clip with it (see [Limits](#limits)). The build releases also contain Ubuntu builds (`whisper-bin-ubuntu-x64.tar.gz`); local-voice was not tested with them, and no real transcription was run on macOS.

### 4. A model

Download one model file from [huggingface.co/ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp). The address of each file is `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-<name>.bin`.

| Model file | Size | Use |
|---|---:|---|
| `ggml-large-v3-turbo-q5_0.bin` | 547 MiB | **Recommended.** By far the most accurate on the test set (see [Accuracy](#accuracy)) |
| `ggml-small.bin` | 466 MiB | For slow computers. About three times the word errors of the recommended model; check the result |
| `ggml-base.bin` | 142 MiB | Not good enough for Arabic (24% of words wrong on clear test speech) |

Use the multilingual models. The `.en` models understand English only.

```bash
# Linux and macOS
curl -L -o ggml-large-v3-turbo-q5_0.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin
```

```powershell
# Windows PowerShell (curl.exe comes with Windows 10 and 11)
curl.exe -L -o ggml-large-v3-turbo-q5_0.bin https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin
```

Pass the file with `--model`, or set `LOCAL_VOICE_MODEL` to its full path so you do not have to repeat it. local-voice never downloads a model by itself.

### 5. Optional: ffmpeg

whisper.cpp reads WAV, MP3, FLAC and Ogg Vorbis by itself. For M4A, MP4, WebM, AAC, AMR (narrow-band and wide-band), 3GP and Ogg Opus files, install [ffmpeg](https://ffmpeg.org/download.html). Ogg Opus is the format of WhatsApp and Telegram voice notes, which are often named `.ogg` or `.opus`: local-voice recognizes it from the file header, whatever the name, and sends it through ffmpeg, because whisper.cpp reads only Ogg Vorbis. local-voice uses ffmpeg to convert the recording to a 16 kHz mono WAV file in a temporary folder that is removed afterwards. It finds `ffmpeg` on `PATH`, or pass `--ffmpeg` or set `LOCAL_VOICE_FFMPEG`.

### 6. Optional: Piper, for `speak`

Only the `speak` command needs Piper. Install it with Python's package manager:

```bash
pip install piper-tts
```

This installs Piper 1.9 and its `piper` command. Piper is GPL-3.0 licensed; local-voice only runs it as a separate program (see [Engine and model licences](#engine-and-model-licences)). Download a voice from [huggingface.co/rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices): each voice is an `.onnx` file with an `.onnx.json` file that must sit next to it. The test set uses `ar_JO-kareem-medium` (Arabic) and `en_US-ljspeech-medium` (English). Pass them with `--voice`, or set `LOCAL_VOICE_VOICE`; pass the program with `--piper` or `LOCAL_VOICE_PIPER` if it is not on `PATH`.

### 7. Check the setup

`doctor` checks every part and says what is missing:

```bash
local-voice doctor --model ggml-large-v3-turbo-q5_0.bin
```

```text
ok    temporary folder: C:\Users\you\AppData\Local\Temp
ok    whisper-cli: whisper.cpp 1.9.6
ok    model: ggml-large-v3-turbo-q5_0.bin (547 MB)
--    ffmpeg: not found (only needed for M4A, MP4, WebM, AAC, AMR, 3GP and Ogg Opus)
ok    piper: piper 1.9.0
Ready.
```

The first line shows the temporary folder of your account (the user name is replaced with `you` here). `--` marks an optional part. Before anything is installed, the report looks like this, and `doctor` exits with code 3:

```text
ok    temporary folder: C:\Users\you\AppData\Local\Temp
FAIL  whisper-cli: whisper-cli (whisper.cpp) was not found. Install it (see README), or pass --whisper with the full path to whisper-cli.
FAIL  model: No model given. Download a whisper.cpp model (see README) and pass --model <file>, or set LOCAL_VOICE_MODEL.
--    ffmpeg: not found (only needed for M4A, MP4, WebM, AAC, AMR, 3GP and Ogg Opus)
--    piper: not found (only needed for speak)
Not ready: fix the FAIL lines above.
```

With `--voice`, `doctor` also checks the Piper voice file. A voice given with `--voice` must be usable, otherwise the report ends with a FAIL line and exit code 3:

```bash
local-voice doctor --model ggml-large-v3-turbo-q5_0.bin --voice nothere.onnx
```

```text
ok    temporary folder: C:\Users\you\AppData\Local\Temp
ok    whisper-cli: whisper.cpp 1.9.6
ok    model: ggml-large-v3-turbo-q5_0.bin (547 MB)
--    ffmpeg: not found (only needed for M4A, MP4, WebM, AAC, AMR, 3GP and Ogg Opus)
ok    piper: piper 1.9.0
FAIL  voice: Voice file not found: nothere.onnx
Not ready: fix the FAIL lines above.
```

A voice set only in `LOCAL_VOICE_VOICE` is reported too, but as an optional part: a missing one is marked `--` and does not stop `doctor`.

### Windows notes

- **Paths with Arabic letters.** whisper-cli 1.9.6 on Windows cannot open a file whose path has letters outside A-Z, for example a recording named <span dir="rtl">اجتماع.wav</span> or a folder under an Arabic user name. local-voice handles this for recordings: it copies each one to a temporary file with a plain name first. Your recordings can have any name.
- **The model path must be plain A-Z.** The model is not copied (it is hundreds of megabytes), so keep it in a folder such as `C:\whisper\models`. local-voice refuses a model path with other letters and says so.
- **Temporary folder.** If the temporary folder of your Windows account has letters outside A-Z (usually because the user name is in Arabic), set `LOCAL_VOICE_TEMP` to a folder with a plain path, such as `C:\voice-temp`. `doctor` reports this. Use a folder that only you use. A new folder directly under `C:\` can be read by every account on the computer, so local-voice protects each `local-voice-…` folder it creates inside `LOCAL_VOICE_TEMP`: it runs `C:\Windows\System32\icacls.exe` to remove the inherited permissions and to give full control to the folder's owner only (OWNER RIGHTS). If that fails, nothing is copied into the folder and the command stops with exit code 3.
- **Piper and Arabic text.** On Windows, Piper reads text in the system code page unless Python's UTF-8 mode is on. `speak` turns it on and passes the text in a UTF-8 file, so Arabic is read correctly.

## Usage

```text
local-voice transcribe <audio...> [options]   Transcribe recordings (text, json, srt or vtt)
local-voice subtitles <transcript.json>       Make SRT or VTT again from a JSON transcript
local-voice clean [file]                      Clean Arabic text from a file or standard input (-)
local-voice speak <text> --voice <v> --out <wav>   Read text aloud into a WAV file with Piper
local-voice bench <folder> [options]          Measure accuracy on recordings with name.gt.txt files
local-voice doctor [options]                  Check that the engine and model are ready
```

Run `local-voice --help` for the full list of options. Every example below was run on the clips in [testset/audio](testset/audio), with `whisper-cli` 1.9.6 and `ggml-large-v3-turbo-q5_0.bin` on a CPU. The clips are invented sentences spoken by a Piper voice, not recordings of real people.

Accepted audio: WAV, MP3, FLAC and Ogg Vorbis directly, and with ffmpeg also M4A, MP4, WebM, AAC, AMR (narrow-band and wide-band), 3GP and Ogg Opus (WhatsApp and Telegram voice notes). The type is checked from the first bytes of the file, not its name, so an Ogg Opus voice note named `.ogg` still goes through ffmpeg. Each file can be up to 2 GB.

**Time.** whisper.cpp works on 30-second windows and loads the model again for every file, so even a 5-second clip took 40 to 50 seconds on the test CPU with the recommended model. Long recordings cost far less per minute, and a GPU build of whisper.cpp is much faster.

### transcribe: speech to text

```bash
local-voice transcribe testset/audio/05-msa-question.wav --model ggml-large-v3-turbo-q5_0.bin
```

```text
هل أنتهينا من مراجعة العقد الجديد مع المورد؟
```

The true text is <span dir="rtl">هل انتهينا من مراجعة العقد الجديد مع المورد؟</span>: the only difference is the hamza on the first alef, a common Whisper habit.

English works the same way, with no extra option:

```bash
local-voice transcribe testset/audio/11-en-meeting.wav --model ggml-large-v3-turbo-q5_0.bin
```

```text
The weekly meeting started at 10 in the morning, and five team members joined.
```

With several files and text output, each text gets a `== file ==` header. A file that fails is reported on standard error and the others are still done; the exit code is then 3.

#### JSON with timed segments

```bash
local-voice transcribe testset/audio/16-msa-short-meeting.wav --model ggml-large-v3-turbo-q5_0.bin --format json
```

```json
{
  "version": 1,
  "file": "16-msa-short-meeting.wav",
  "engine": "whisper-cli",
  "model": "ggml-large-v3-turbo-q5_0.bin",
  "language": "ar",
  "segments": [
    {
      "start": 0,
      "end": 19,
      "text": "صباح الخير جميعاً، نبدأ الاجتماع الآن، على سلمة أن ترسل التقرير المالي إلى الإدارة قبل يوم الخميس، هل أنتهينا من مراجعة العقد الجديد مع الموريد؟"
    },
    {
      "start": 19,
      "end": 23,
      "text": "شكراً لكم، نلتقي الأسبوع القادم،"
    }
  ],
  "text": "صباح الخير جميعاً، نبدأ الاجتماع الآن، على سلمة أن ترسل التقرير المالي إلى الإدارة قبل يوم الخميس، هل أنتهينا من مراجعة العقد الجديد مع الموريد؟\nشكراً لكم، نلتقي الأسبوع القادم،",
  "notes": []
}
```

Times are in seconds. `language` is the language whisper.cpp detected. `notes` lists what the cleaning changed (see [Arabic post-processing](#arabic-post-processing)); notes are also printed to standard error. Keep the JSON file: `subtitles` can make new subtitles from it without transcribing again.

#### Subtitles

```bash
local-voice transcribe testset/audio/16-msa-short-meeting.wav --model ggml-large-v3-turbo-q5_0.bin --format srt
```

```text
1
00:00:00,000 --> 00:00:10,895
صباح الخير جميعاً، نبدأ الاجتماع الآن، على
سلمة أن ترسل التقرير المالي إلى الإدارة

2
00:00:10,895 --> 00:00:19,000
قبل يوم الخميس، هل أنتهينا من مراجعة العقد
الجديد مع الموريد؟

3
00:00:19,000 --> 00:00:23,000
شكراً لكم، نلتقي الأسبوع القادم،
```

Lines are split at spaces, at most 42 characters and 2 lines per caption by default (`--max-chars`, `--max-lines`). A long segment becomes several captions, and its time is shared out by the number of characters. SRT files start with a UTF-8 byte order mark, so older players read the Arabic correctly. `--format vtt` writes WebVTT:

```bash
local-voice transcribe testset/audio/16-msa-short-meeting.wav --model ggml-large-v3-turbo-q5_0.bin --format vtt
```

```text
WEBVTT

00:00:00.000 --> 00:00:10.895
صباح الخير جميعاً، نبدأ الاجتماع الآن، على
سلمة أن ترسل التقرير المالي إلى الإدارة

00:00:10.895 --> 00:00:19.000
قبل يوم الخميس، هل أنتهينا من مراجعة العقد
الجديد مع الموريد؟

00:00:19.000 --> 00:00:23.000
شكراً لكم، نلتقي الأسبوع القادم،
```

#### Many files into a folder

`--out` writes one input to a file. `--out-dir` writes `<name>.<ext>` for each input:

```bash
local-voice transcribe testset/audio/04-msa-action.wav testset/audio/12-en-action.wav --model ggml-large-v3-turbo-q5_0.bin --format srt --out-dir subs
```

```text
local-voice: wrote subs\04-msa-action.srt
local-voice: wrote subs\12-en-action.srt
```

All output names are checked before the slow work starts: an existing file stops the run unless you pass `--force`, and so do two inputs that would write the same file. An output that is also one of the inputs is always refused, even with `--force`. On Windows and macOS the check ignores letter case, and it also compares the file itself, so `--out REC.WAV --force` cannot overwrite `rec.wav`.

#### Language: why the default is auto

`--lang` sets the spoken language (`ar`, `en` and so on). The default is `auto`, and that is a measured choice. With `--lang ar`, Whisper does not stop at Arabic speech. Given English speech, it wrote an Arabic phrase that was never said:

```bash
local-voice transcribe testset/audio/12-en-action.wav --model ggml-large-v3-turbo-q5_0.bin --lang ar
```

```text
ترجمة نانسي قنقر
```

The clip says "Please send the updated budget to the finance team before Thursday.", and the default `auto` wrote exactly these words, all in capital letters ("PLEASE SEND THE UPDATED BUDGET TO THE FINANCE TEAM BEFORE THURSDAY."), which the normalized scores ignore. The phrase <span dir="rtl">ترجمة نانسي قنقر</span> is a subtitle credit that Whisper learned from subtitled videos. With `--lang ar`, it also wrote it on the silence clip [15-silence.wav](testset/audio/15-silence.wav), where `auto` wrote nothing. On the Arabic clips, `auto` and `ar` gave the same results. Use `--lang ar` only for recordings that are entirely Arabic speech, and check the result.

#### Names and terms: --prompt

`--prompt` passes words to expect, such as names and terms, to whisper.cpp. It can help, but on the test set it did not: with `--prompt "سلمى"` the name still came out as <span dir="rtl">سلم</span>, and on one clip Whisper added repeated words at the end:

```bash
local-voice transcribe testset/audio/04-msa-action.wav --model ggml-large-v3-turbo-q5_0.bin --prompt "سلمى"
```

```text
على سلم أن ترسل التقرير المالي إلى الإدارة قبل يوم الخميسل الخميسل الخميسل
```

Compare the result with and without a prompt on your own recordings before you use it.

#### With a whisper-server

whisper.cpp also has `whisper-server`, which keeps one model loaded and answers requests. Start it on this machine, then pass `--engine whisper-server`:

```bash
whisper-server -m ggml-large-v3-turbo-q5_0.bin --host 127.0.0.1 --port 8080
local-voice transcribe testset/audio/05-msa-question.wav --engine whisper-server
```

```text
هل أنتهينا من مراجعة العقد الجديد مع المورد؟
```

The default address is `http://127.0.0.1:8080`; pass another with `--url`. It must be on this machine. Any other address is refused before the file is read, with exit code 3:

```bash
local-voice transcribe testset/audio/05-msa-question.wav --engine whisper-server --url http://192.168.1.20:8080
```

```text
local-voice: Refusing to send audio to http://192.168.1.20:8080: only a server on this machine (localhost, 127.0.0.1 or [::1]) is allowed, so recordings never leave it.
```

The server and the program can split speech into segments differently, so the text output can break lines in other places. On the test CPU the server was not faster per clip than `whisper-cli`. `--threads` applies to `whisper-cli` only; set the server's threads when you start it.

### subtitles: new subtitles from a JSON transcript

`subtitles` makes SRT (the default) or WebVTT again from a JSON file written by `transcribe --format json`, for example with shorter lines. Here `meeting.json` is the JSON output shown above:

```bash
local-voice subtitles meeting.json --format vtt --max-chars 30 --max-lines 1
```

```text
WEBVTT

00:00:00.000 --> 00:00:03.144
صباح الخير جميعاً، نبدأ

00:00:03.144 --> 00:00:06.698
الاجتماع الآن، على سلمة أن

00:00:06.698 --> 00:00:09.842
ترسل التقرير المالي إلى

00:00:09.842 --> 00:00:13.396
الإدارة قبل يوم الخميس، هل

00:00:13.396 --> 00:00:17.496
أنتهينا من مراجعة العقد الجديد

00:00:17.496 --> 00:00:19.000
مع الموريد؟

00:00:19.000 --> 00:00:22.097
شكراً لكم، نلتقي الأسبوع

00:00:22.097 --> 00:00:23.000
القادم،
```

You can correct the text in the JSON file first: `subtitles` uses the `start`, `end` and `text` of each segment. A JSON file without `segments` is refused with exit code 2.

### clean: fix Arabic text from any source

`clean` reads a file, or standard input when no file (or `-`) is given, and prints the cleaned text. It does the same cleanup as `transcribe`, so you can use it on transcripts from other tools.

A phrase of 2 to 8 words repeated more than three times in a row, a known Whisper loop, is cut to one copy:

```bash
echo "شكرا لكم، نلتقي الأسبوع القادم. نلتقي الأسبوع القادم. نلتقي الأسبوع القادم. نلتقي الأسبوع القادم. نلتقي الأسبوع القادم." | local-voice clean
```

```text
شكرا لكم، نلتقي الأسبوع القادم.
```

On standard error, `clean` says what it removed:

```text
Removed 4 repeated phrases. Use --keep-repeats to keep them.
```

A single word gets a higher limit, because people repeat one word for emphasis. It is cut only when it comes more than six times in a row, so this stays as it is:

```bash
echo "لا لا لا لا لن نؤجل الاجتماع" | local-voice clean
```

```text
لا لا لا لا لن نؤجل الاجتماع
```

`--keep-repeats` turns loop removal off. Digits and search normalization:

```bash
echo "موعد التسليم في ١٥ آذار" | local-voice clean --digits latin
```

```text
موعد التسليم في 15 آذار
```

```bash
echo "الاجتماع الساعة 10 صباحا" | local-voice clean --digits arabic
```

```text
الاجتماع الساعة ١٠ صباحا
```

`--digits arabic` leaves the digits alone in words that contain Latin letters, such as names and codes:

```bash
echo "نتائج فحص COVID-19 في الملف رقم 7" | local-voice clean --digits arabic
```

```text
نتائج فحص COVID-19 في الملف رقم ٧
```

```bash
echo "إِلى الإدارةِ قبلَ يومِ الخميسِ" | local-voice clean --normalize
```

```text
الي الادارة قبل يوم الخميس
```

`--normalize` works line by line, so the line breaks of the text stay where they are.

### speak: text to a WAV file

`speak` reads text aloud into a WAV file with Piper on this machine. It is meant for building test sets and for hearing a text, not for publishing audio (see the voice licence in [Engine and model licences](#engine-and-model-licences)).

```bash
local-voice speak "مرحبا بكم في اجتماع اليوم." --voice ar_JO-kareem-medium.onnx --out welcome.wav
```

```text
local-voice: wrote welcome.wav (125484 bytes)
```

`--file` reads a longer text from a UTF-8 file instead (up to 100,000 characters). `--speed` sets Piper's length scale (1 is normal, smaller is faster) and `--pause` the silence after each sentence in seconds. `--out` must end in `.wav`, and an existing file is replaced only with `--force`.

### bench: measure accuracy

`bench` transcribes every recording in a folder that has a true text next to it (`name.wav` with `name.gt.txt`) and reports the error rates. Progress lines go to standard error.

```bash
local-voice bench testset/audio --model ggml-large-v3-turbo-q5_0.bin
```

```text
Engine: whisper.cpp 1.9.6, model ggml-large-v3-turbo-q5_0.bin

| Sample | Audio s | CER % | WER % | CER % (normalized) | WER % (normalized) | Time ms |
|---|---:|---:|---:|---:|---:|---:|
| 01-msa-meeting | 10.6 | 1.4 | 8.3 | 0 | 0 | 40111 |
| 02-msa-sales | 9.6 | 1.4 | 9.1 | 0 | 0 | 40276 |
| 03-msa-deadline | 9.6 | 3.1 | 16.7 | 0 | 0 | 40114 |
| 04-msa-action | 7.9 | 3.4 | 18.2 | 1.7 | 9.1 | 41747 |
| 05-msa-question | 6.6 | 2.3 | 12.5 | 0 | 0 | 52064 |
| 06-msa-paragraph | 23.4 | 1.1 | 6.9 | 0 | 0 | 54407 |
| 07-levantine-wording | 8.2 | 3.7 | 20 | 0 | 0 | 43733 |
| 08-levantine-wording | 5.8 | 8.1 | 42.9 | 2.9 | 14.3 | 39440 |
| 09-gulf-wording | 5.4 | 5.6 | 28.6 | 2.9 | 14.3 | 39360 |
| 10-gulf-wording | 6.6 | 4.9 | 28.6 | 0 | 0 | 39350 |
| 11-en-meeting | 6.3 | 3.8 | 7.1 | 3.9 | 7.1 | 39315 |
| 12-en-action | 5.7 | 80.6 | 100 | 0 | 0 | 39476 |
| 13-msa-noisy | 10.6 | 2.7 | 16.7 | 0 | 0 | 39905 |
| 14-msa-fast | 8 | 4.7 | 8.3 | 3.2 | 8.3 | 39641 |
| 16-msa-short-meeting | 24.3 | 4.6 | 26.7 | 1.2 | 6.7 | 41582 |
| **All 15** | 148.6 | **7.9** | **21.2** | **0.9** | **3.6** | 630521 |

| Clip with no speech | Audio s | Invented words | Text |
|---|---:|---:|---|
| 15-silence | 8 | 0 | - |
```

The **normalized** columns ignore punctuation, diacritics, tatweel, the forms of alef and yaa, the kind of digits and letter case, which is the usual way speech recognition is scored. Most of the gap to the exact columns is punctuation and the hamza on alef; on clip 12 it is letter case, because the model wrote the English sentence in capitals. A clip whose `.gt.txt` is empty counts as having no speech: there the bench counts the words the engine wrote anyway. `--json` prints the full result, including each transcript. The bench uses the same engine and text options as `transcribe`, so you can compare models and settings.

To measure on your own recordings, make a folder of pairs: `name.wav` and `name.gt.txt` with the true text in UTF-8. `bench` picks up recordings named `.wav`, `.mp3`, `.flac`, `.ogg`, `.opus`, `.m4a`, `.mp4`, `.webm`, `.aac`, `.amr` and `.3gp`; the types that need ffmpeg need it here too. Recordings without a `.gt.txt` file are skipped. Only use recordings that you have the right to use.

### doctor: check the setup

`doctor` checks the temporary folder, `whisper-cli` and the model (or, with `--engine whisper-server`, that the server answers), and reports ffmpeg and Piper as optional parts. With `--voice` it also checks the Piper voice file, and a bad one makes `doctor` fail; a voice from `LOCAL_VOICE_VOICE` is reported as optional. It exits with 0 when ready and 3 when not. `--json` prints the report as JSON. Examples are in [Install](#7-check-the-setup).

```bash
local-voice doctor --engine whisper-server
```

```text
ok    temporary folder: C:\Users\you\AppData\Local\Temp
ok    whisper-server: http://127.0.0.1:8080 answered 200
--    ffmpeg: not found (only needed for M4A, MP4, WebM, AAC, AMR, 3GP and Ogg Opus)
--    piper: not found (only needed for speak)
Ready.
```

### All options

| Option | Default | Commands | Description |
|---|---|---|---|
| `--engine <name>` | `whisper-cli` | transcribe, bench, doctor | `whisper-cli` runs whisper.cpp on this machine; `whisper-server` sends the audio to a whisper.cpp server on this machine |
| `--whisper <path>` | found on its own | transcribe, bench, doctor | Full path to `whisper-cli` |
| `--model <file>` | `LOCAL_VOICE_MODEL` | transcribe, bench, doctor | whisper.cpp model file, such as `ggml-large-v3-turbo-q5_0.bin`. Needed with `whisper-cli` |
| `--url <url>` | `http://127.0.0.1:8080` | transcribe, bench, doctor | whisper-server address. Must be on this machine |
| `--lang <code>` | `auto` | transcribe, bench | Spoken language: `ar`, `en` and so on, or `auto`. See [Language](#language-why-the-default-is-auto) |
| `--threads <n>` | whisper.cpp's own | transcribe, bench | CPU threads for `whisper-cli`, 1 to 256 |
| `--prompt <text>` | none | transcribe, bench | Words to expect, such as names and terms. Up to 1,000 characters |
| `--timeout <seconds>` | `10800` (`600` for speak) | transcribe, bench, speak | Time limit for each recording. It applies to the ffmpeg conversion too |
| `--ffmpeg <path>` | found on its own | transcribe, bench, doctor | Full path to ffmpeg, for M4A, MP4, WebM, AAC, AMR, 3GP and Ogg Opus files |
| `--digits <mode>` | `keep` | transcribe, bench, clean | `keep`, `latin` (0-9) or `arabic` (٠-٩) |
| `--normalize` | off | transcribe, bench, clean | Search form: no diacritics or tatweel, one form of alef and yaa |
| `--keep-repeats` | off | transcribe, bench, clean | Do not remove phrases that Whisper repeats in a loop |
| `--format <f>` | `text` (transcribe), `srt` (subtitles) | transcribe, subtitles | transcribe: `text`, `json`, `srt` or `vtt`. subtitles: `srt` or `vtt` |
| `--out <file>` | screen | transcribe, subtitles, clean, speak | Write to a file. One input only. Needed for speak |
| `--out-dir <folder>` | none | transcribe | Write `<name>.<ext>` for each input into this folder |
| `--force` | off | transcribe, subtitles, clean, speak | Replace output files that exist |
| `--max-chars <n>` | `42` | transcribe, subtitles | Subtitles: longest line, 10 to 200 characters |
| `--max-lines <n>` | `2` | transcribe, subtitles | Subtitles: lines per caption, 1 to 4 |
| `--rtl <mode>` | `auto` | transcribe, subtitles | Subtitles: right-to-left mark at the start of Arabic lines: `auto`, `always` or `never`. See [Arabic post-processing](#arabic-post-processing) |
| `--json` | off | bench, doctor | Print JSON |
| `--voice <file.onnx>` | `LOCAL_VOICE_VOICE` | speak, doctor | Piper voice file. Its `.onnx.json` file must be next to it. With doctor, a bad voice file is a failure |
| `--piper <path>` | found on its own | speak, doctor | Full path to the piper program |
| `--file <file>` | none | speak | Read the text from a UTF-8 file |
| `--speed <n>` | Piper's own | speak | Piper length scale, 0.25 to 4: 1 normal, 0.8 faster, 1.2 slower |
| `--pause <seconds>` | Piper's own | speak | Silence after each sentence, 0 to 10 |
| `-h`, `--help` | | | Show the help |
| `-v`, `--version` | | | Show the version |

An option that a command does not take is an error, for example `local-voice clean --model x` stops with `clean does not take --model` and exit code 2.

Environment variables:

| Variable | Use |
|---|---|
| `LOCAL_VOICE_WHISPER` | Full path to `whisper-cli` (same as `--whisper`) |
| `LOCAL_VOICE_MODEL` | Model file (same as `--model`) |
| `LOCAL_VOICE_FFMPEG` | Full path to ffmpeg |
| `LOCAL_VOICE_PIPER` | Full path to piper |
| `LOCAL_VOICE_VOICE` | Piper voice file |
| `LOCAL_VOICE_TEMP` | Folder for temporary copies. On Windows, needed when the temporary folder of your account has letters outside A-Z; use a folder that only you use (see [Windows notes](#windows-notes)) |

Programs are looked for in this order: the option (`--whisper`, `--ffmpeg`, `--piper`), the environment variable, and then the program name on `PATH`. A value with a folder in it, such as `C:\whisper\Release\whisper-cli.exe` or `./whisper-cli`, is used as given. A bare name, such as `whisper-cli` (also when an environment variable holds a bare name), is looked up only in the absolute folders listed in `PATH`, never in the current folder. On Windows only `.exe` and `.com` files are started, so a `.cmd` or `.bat` wrapper on `PATH` is not used.

### Exit codes

| Code | Meaning |
|---|---|
| `0` | Done |
| `1` | Unexpected error, such as a bug or a file that cannot be written |
| `2` | Wrong input: an unknown command or option, a wrong option value, a missing or unsupported audio file, a missing model or a file that is not a whisper.cpp model, an output file that exists without `--force`, or a recording that needs ffmpeg when ffmpeg is not installed |
| `3` | Engine problem: whisper-cli, Piper or ffmpeg was not found or failed, an engine returned segments without valid times, the whisper-server did not answer, a server address or proxy setup was refused, a temporary folder in `LOCAL_VOICE_TEMP` could not be limited to your account (Windows), `doctor` found a missing part, or at least one of several recordings failed |

Running `local-voice` with no command prints the help and exits with 2.

## Arabic post-processing

`transcribe`, `bench` and `clean` pass every text through the same steps, in this order:

1. **Invisible marks removed.** Direction marks (such as U+200E and U+200F), zero-width spaces and the byte order mark break search and comparisons, so they are always removed.
2. **Spaces tidied.** Runs of spaces become one space, lines are trimmed, and there is never more than one empty line in a row. The space before punctuation (<span dir="rtl">، ؛ ؟</span> . , ! ? : ;) is removed when the punctuation ends a word, that is, when a space, the end of the line, a closing quote or a closing bracket follows it. Punctuation that starts a word keeps its space, so <span dir="rtl">انسخ الملف .env</span> stays as it is.
3. **Loops removed** (on by default, off with `--keep-repeats`). Whisper sometimes repeats a phrase again and again. A phrase of 2 to 8 words that comes more than three times in a row is cut to one copy. A single word is cut to one copy only when it comes more than six times in a row, so an emphatic <span dir="rtl">لا لا لا لا</span> stays. A segment that repeats the one before it word for word is merged into it only when it starts at most 1 second after the one before ends; the same short answer said twice with a pause between is kept twice.
4. **Digits** (`--digits`). `latin` turns Arabic-Indic digits (٠-٩) and Persian digits into 0-9; `arabic` turns digits into ٠-٩, except in words that contain Latin letters, such as `COVID-19`, `MP4` or `v1.9.6`.
5. **Search normalization** (`--normalize`, off by default). Removes diacritics and tatweel and unifies the forms of alef and yaa, as in <span dir="rtl">إِلى</span> → <span dir="rtl">الي</span>. It works line by line and keeps the line breaks. Use it for search indexes, not for text that people will read.

For transcripts, one more rule applies: **a segment with no letter or digit is dropped.** The large-v3-turbo model writes a lone `.` on silence; such segments are not speech. Each change is listed in the transcript's `notes` and printed to standard error, for example:

```text
local-voice: testset/audio/15-silence.wav: Dropped 1 segment with only punctuation or symbols.
```

**Subtitles and direction.** A player decides the direction of each subtitle line from its first strong letter. A line that has Arabic but starts with a Latin word, such as <span dir="rtl">Zoom هو رابط الاجتماع</span>, would show left to right. With `--rtl auto` (the default), local-voice puts an invisible right-to-left mark (U+200F) at the start of exactly those lines. `always` marks every line that has Arabic, and `never` marks none. In WebVTT, `&`, `<` and `>` are escaped. In both formats, `-->` and longer arrows such as `--->` inside the text become `->`, because they would be read as a timing line.

**Subtitle times.** Times are rounded to whole milliseconds, a caption never starts before the one before it, and every caption ends at least 1 millisecond after it starts. A segment from the engine without valid numeric start and end times stops the transcription with an engine error (exit code 3) instead of producing broken subtitles.

The normalization and digit functions come from [arabic-kit](https://github.com/malik7mb7/arabic-kit). Its `text.js` is copied into [src/vendor/arabic-kit](src/vendor/arabic-kit/README.md), so local-voice keeps zero dependencies.

## Accuracy

These are the measured results from [docs/ACCURACY.md](docs/ACCURACY.md). They come from the 15 speech clips and 1 silence clip in [testset/audio](testset/audio): invented sentences spoken by Piper voices in a quiet room, with no real people. **The numbers show the best case.** Real meetings have several speakers, cross-talk, echo, accents and dialect.

All 15 speech clips together (148.6 seconds of audio), whisper.cpp 1.9.6 on a CPU, `--lang auto`. These totals are pooled, as `bench` prints them: all errors divided by all words or characters of the true texts.

| Model | WER % normalized | CER % normalized | WER % exact | Words invented on silence |
|---|---:|---:|---:|---:|
| `ggml-base.bin` (142 MiB) | 24.4 | 5.8 | 30.6 | 0 |
| `ggml-small.bin` (466 MiB) | 9.8 | 2.0 | 22.3 | 1 |
| `ggml-large-v3-turbo-q5_0.bin` (547 MiB) | **3.6** | **0.9** | 21.2 | 0 |

What they show (the figures for a group of clips, such as the clean MSA clips, are the mean of the per-clip error rates, not pooled):

- **Clear Modern Standard Arabic is transcribed well** by the recommended model: 1.5% of words wrong on the clean MSA clips, after normalization (mean of the per-clip error rates; pooled over all their words, 1.2%).
- **Most exact errors are punctuation and hamza** (<span dir="rtl">أنتهينا</span> for <span dir="rtl">انتهينا</span>). Names suffer too: <span dir="rtl">سلمى</span> became <span dir="rtl">سلم</span> with every model.
- **`--lang ar` invents text.** With it, English speech came out as invented Arabic (both English clips with the base model, one of the two with the small and recommended models), and every model wrote a phrase on the silence clip. With `auto` this did not happen. See [Language](#language-why-the-default-is-auto).
- **The dialect clips do not measure dialect.** They use Levantine and Gulf words, but the voice reads them as written. They show how Whisper spells dialect words, not how well it hears dialect speech.

**Dialects are weak.** local-voice does not claim dialect support. Published zero-shot results on real speech, word error rate % with Whisper large-v3 (the larger model; the turbo model scored worse where both were measured):

| Data set | What it is | WER % | Source |
|---|---|---:|---|
| Casablanca, Egypt | TV series, Egyptian | 59.1 | [Talafha et al., EMNLP 2024](https://arxiv.org/abs/2410.04527), table 3 |
| Casablanca, Jordan | TV series, Jordanian | 48.4 | same |
| Casablanca, Palestine | TV series, Palestinian | 58.0 | same |
| Casablanca, UAE | TV series, Emirati | 62.3 | same |
| SADA | Saudi TV, mostly Gulf | 56.0 (turbo 60.4) | [Wang et al., Open Universal Arabic ASR Leaderboard](https://arxiv.org/abs/2412.13788), table 1 |
| MGB-2 | Al Jazeera broadcasts | 16.3 (turbo 17.8) | same |

The Casablanca figures are before text normalization; with normalization they are 49.0 (Egypt), 39.7 (Jordan), 50.2 (Palestine) and 52.9 (UAE). For Egyptian, Levantine or Gulf meetings, expect around one word in two to be wrong even with the largest Whisper model. Use such a transcript as a draft to correct, not as a record. Run `bench` on a few of your own recordings before you rely on the results.

## Library use

The package also works as a library. Import from `src/index.js`:

```js
import { createEngine, transcribeFile } from "./src/index.js";

const engine = await createEngine({ model: process.env.LOCAL_VOICE_MODEL });
const t = await transcribeFile(engine, "testset/audio/05-msa-question.wav");

console.log(engine.describe);
console.log(t.language, t.segments);
```

```text
whisper.cpp 1.9.6, model ggml-large-v3-turbo-q5_0.bin
ar [
  {
    start: 0,
    end: 5.28,
    text: 'هل أنتهينا من مراجعة العقد الجديد مع المورد؟'
  }
]
```

The text functions need no engine:

```js
import { cleanText, rtlLine, score, isLoopbackUrl } from "./src/index.js";

console.log(cleanText("الاجتماع الساعة ١٠ صباحا", { digits: "latin" }));

const line = rtlLine("Zoom هو رابط الاجتماع");
console.log(line.codePointAt(0).toString(16));

const truth = "هل انتهينا من مراجعة العقد؟";
const heard = "هل أنتهينا من مراجعة العقد";
console.log(score(truth, heard).wer, score(truth, heard, { normalized: true }).wer);
console.log(isLoopbackUrl("http://127.0.0.1:8080"), isLoopbackUrl("http://192.168.1.20:8080"));
```

```text
{ text: 'الاجتماع الساعة 10 صباحا', repeatsRemoved: 0 }
200f
0.4 0
true false
```

Main exports:

| Export | What it does |
|---|---|
| `createEngine(options)` | Prepares an engine and checks it before any audio is read. Options: `engine`, `whisper`, `model`, `url`, `lang`, `threads`, `prompt`, `timeoutMs`, `ffmpeg`, `env` |
| `transcribeFile(engine, path, cleanOptions)` | Transcribes and cleans one file. Returns `{ version, file, engine, model, language, segments, text, notes }` |
| `segmentsOf(data)` | Checks a parsed JSON transcript and returns its segments |
| `cleanText(text, { digits, normalize, collapse })` | The post-processing steps for one text. Returns `{ text, repeatsRemoved }` |
| `cleanSegments(segments, options)`, `collapseRepeats(text)`, `hasArabic(text)` | The transcript cleaning helpers |
| `toSrt(segments, options)`, `toVtt(segments, options)` | Subtitles. Options: `maxChars`, `maxLines`, `rtl` (and `bom` for SRT) |
| `toCues`, `wrapWords`, `rtlLine`, `formatTime` | The subtitle helpers |
| `score(reference, hypothesis, { normalized })` | CER and WER of one text against the true text |
| `editDistance`, `comparable` | The parts of `score` |
| `runBench(engine, folder, cleanOptions)`, `formatBench(result)`, `findSamples(folder)` | The `bench` command as functions |
| `findPiper`, `speak`, `checkVoice` | Text to speech with Piper |
| `inspectAudio`, `sniffFormat`, `wavInfo`, `encodeWav`, `decodeWav`, `resample` | Check audio files and handle small WAV files |
| `isLoopbackUrl(url)`, `proxyInUse()`, `assertLocal(url)` | The rules that keep audio on this machine |
| `findWhisper`, `checkModel` | What `doctor` uses |

Errors from wrong input are `InputError`; errors from an engine are `EngineError`, and a refused address or proxy is `LocalOnlyError`, a kind of `EngineError`. All three are exported.

When you pass your own `env` to `createEngine`, the proxy check looks at both that `env` and the environment of the Node.js process, because `fetch` takes its proxy settings from the process environment. A proxy setup in either one is refused.

## Privacy

local-voice is made for recordings you do not want to upload: meetings, interviews, calls and voice notes.

- **Nothing is uploaded.** With `whisper-cli`, the default, local-voice makes no network requests at all. Its only network code is the request to a whisper-server, and that must be on this machine.
- **Nothing is downloaded.** local-voice never fetches models, voices or updates. You download the model and pass it with `--model`.
- **Server addresses must be on this machine.** `--url` must point to `localhost`, an address in `127.0.0.0/8`, or `[::1]`. Any other address is refused before the recording is read, so a typo cannot send it to another computer. Addresses with a user name or password are refused too.
- **Redirects are refused.** If the server tries to forward the request to another address, the request fails instead of following it.
- **Proxy mode is refused.** When Node.js is set to send requests through a proxy (`NODE_USE_ENV_PROXY=1` or `--use-env-proxy` together with `HTTP_PROXY` or `HTTPS_PROXY`), even a request to `127.0.0.1` can go to the proxy. local-voice then refuses to send the recording. Unset those variables for local-voice.
- **A local server is still a separate program.** whisper-server listens on `127.0.0.1` by default. Do not start it with `--host 0.0.0.0`, which lets other computers on the network use it. A program on `localhost` could also pass data on, so use the official whisper.cpp build.
- **Programs run without a shell.** whisper-cli, ffmpeg and Piper are started directly with a list of arguments, so file names cannot be run as commands.
- **A program planted in the current folder is never run.** A bare program name (`whisper-cli`, `ffmpeg`, `piper`, also when a `LOCAL_VOICE_*` variable holds a bare name) is looked up only in the absolute folders listed in `PATH`, never in the current folder. On Windows only `.exe` and `.com` files are started. A path with a folder in it is used as you gave it.
- **ffmpeg reads local files only.** ffmpeg runs with `-protocol_whitelist file` and gets the input as `file:<path>`, so a file name is never treated as a network address and ffmpeg cannot open any other protocol. The conversion stops at the `--timeout` limit.
- **Temporary files are private and deleted.** Each recording is copied into a new folder (`local-voice-…` in your system temporary folder, or in `LOCAL_VOICE_TEMP`), created for your account only. On Windows, a folder made inside `LOCAL_VOICE_TEMP` is limited to its owner with `C:\Windows\System32\icacls.exe` before anything is copied into it; if that fails, the command stops and nothing is copied. Choose a `LOCAL_VOICE_TEMP` folder that only you use. The folder is removed when the recording is done, after an error, and when you press Ctrl+C (or Ctrl+Break on Windows) or the process is stopped with SIGTERM or SIGHUP. A forced kill or a power cut can leave it behind; delete leftover `local-voice-…` folders by hand then.
- **Your transcripts are as private as your recordings.** Store the text, JSON and subtitle files with the same care.

What local-voice does not control: whisper.cpp, ffmpeg and Piper are separate programs. Get them from their official sources.

## Limits

- **Tested on a synthesized test set only.** 16 invented clips spoken by Piper voices. Real recordings will do worse. Measure on your own recordings with `bench`.
- **Real runs mostly on Windows.** All real runs shown in this README were done by hand on Windows 11 with a CPU. On Linux, the automated checks transcribe one clip for real (see below); macOS had no real transcription.
- **What the automated checks cover.** On every push, the tests run on Ubuntu, macOS and Windows with Node.js 22 and 24. They use stand-in programs for whisper-cli, ffmpeg and Piper and run offline. One more Linux job builds whisper.cpp 1.9.6 from source, downloads `ggml-base.bin` (checked by SHA-1) and transcribes test clip 05 for real. The checks do **not** run ffmpeg or Piper, do no real transcription on Windows or macOS, build no GPU version of whisper.cpp, do not start whisper-server, and do not run the accuracy bench.
- **ffmpeg conversion was not part of the measured runs.** The automated tests cover it with a stand-in program; try it on one of your files before a large batch.
- **Dialects are weak.** For real Levantine, Gulf and other dialect speech, published results show around one word in two wrong (see [Accuracy](#accuracy)). The test set cannot measure this.
- **Not in version 0.1:** meeting summaries, live dictation or microphone input, typing into other programs, speaker labels (who said what), translation, other engines (faster-whisper, Vosk, sherpa-onnx), automatic model download, and a graphical interface.
- **Slow on a CPU.** Even a short clip took 40 to 50 seconds with the recommended model on the test machine.
- **`--lang ar` invents text** on English speech and on silence. Keep the default `auto` unless the recording is entirely Arabic.
- **Names are often misspelled**, and `--prompt` did not fix this on the test set.
- **whisper-server** takes WAV, MP3, FLAC and Ogg Vorbis; other types, Ogg Opus included, are converted with ffmpeg first, as with `whisper-cli`.

## Engine and model licences

local-voice itself is MIT licensed. The engines, models and voices are separate software with their own licences. Check the licence of each one you use, especially for commercial work.

| Engine, model or voice | Licence | Note |
|---|---|---|
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | MIT | |
| Whisper models (`ggml-*.bin`) | MIT | From [openai/whisper](https://github.com/openai/whisper). The Hugging Face card of `openai/whisper-large-v3` says Apache-2.0; both allow commercial use |
| [Piper](https://github.com/OHF-Voice/piper1-gpl) 1.9 (`piper-tts`) | **GPL-3.0** | local-voice runs Piper as a separate program and contains none of its code, so the GPL does not change local-voice's MIT licence. Only `speak` uses it |
| Piper voice [`ar_JO-kareem`](https://huggingface.co/rhasspy/piper-voices/tree/main/ar/ar_JO/kareem) | **Training-data licence not stated** | The voices repository says MIT, but the voice's model card says only "License: See URL" for its training data, and that [data repository](https://github.com/AliMokhammad/arabicttstrain) has no licence file. Fine for your own test audio; get legal advice before you use its audio in a product |
| Piper voice [`en_US-ljspeech`](https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/ljspeech) | Training data in the **public domain** | Trained on [LJ Speech](https://keithito.com/LJ-Speech-Dataset/). Speaks the English test clips (11 and 12) |
| [ffmpeg](https://ffmpeg.org/legal.html) | LGPL-2.1 or GPL, depending on the build | Optional, run as a separate program |

Models and voices that local-voice does **not** use, and why:

| Model or voice | Licence | Note |
|---|---|---|
| Meta MMS ([mms-1b-all](https://huggingface.co/facebook/mms-1b-all)) | CC-BY-NC-4.0 | **Non-commercial** |
| Meta SeamlessM4T v2 ([seamless-m4t-v2-large](https://huggingface.co/facebook/seamless-m4t-v2-large)) | CC-BY-NC-4.0 | **Non-commercial** |
| Meta MMS-TTS ([mms-tts-ara](https://huggingface.co/facebook/mms-tts-ara)) | CC-BY-NC-4.0 | **Non-commercial** text to speech |
| Coqui XTTS-v2 | Coqui Public Model License | **Non-commercial** text to speech |
| Piper voice [`en_US-lessac`](https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/lessac) | Training data: Blizzard 2013 (Lessac) | **Research-only** data licence, so the English test clips use `en_US-ljspeech` instead |
| [Vosk](https://alphacephei.com/vosk/models) `vosk-model-ar-0.22-linto-1.1.0` (large Arabic model) | **AGPL** | The smaller `vosk-model-ar-mgb2-0.4` is Apache-2.0 |

## FAQ

### What does local-voice need to run?

Node.js 22 or newer, whisper.cpp's `whisper-cli` (or a running `whisper-server`) and a whisper.cpp model file. ffmpeg is optional, for M4A, MP4, WebM, AAC, AMR, 3GP and Ogg Opus files (such as WhatsApp and Telegram voice notes), and Piper is optional, for `speak`. There are no npm dependencies. The real runs in this README were done on Windows 11 with a CPU only; the automated tests also run on Linux and macOS (see [Limits](#limits)).

### Which model should I use?

`ggml-large-v3-turbo-q5_0.bin` (547 MiB). It was clearly the most accurate on the test set, and it is less than half the size of large-v3. Use `ggml-small.bin` on slow computers and check the result. `base` is not good enough for Arabic.

### Does it understand my dialect?

Not reliably. Published results for Whisper on real Levantine, Gulf and Egyptian speech show about half the words wrong, against under 20% on Arabic news broadcasts. local-voice does not claim dialect support. Try `bench` on a few of your own recordings with their true texts.

### Why does the text have hamza on words that should not have it?

Whisper often writes <span dir="rtl">أ</span> where the word has a plain <span dir="rtl">ا</span>, as in <span dir="rtl">أنتهينا</span>. local-voice does not change the spelling of words. For search, `--normalize` unifies all forms of alef.

### Does it work without the internet?

Yes. After you have downloaded whisper.cpp and a model, local-voice needs no network at all with the default `whisper-cli` engine.

### Can it write subtitles for a video?

Yes, if ffmpeg is installed: `local-voice transcribe video.mp4 --model ggml-large-v3-turbo-q5_0.bin --format srt --out video.srt`. ffmpeg takes the sound out of the video first. Read the subtitles before you publish them.

## Related

- [arabic-kit](https://github.com/malik7mb7/arabic-kit): Arabic text utilities for JavaScript and PHP. local-voice uses its normalization and digit functions.
- [arabic-ocr](https://github.com/malik7mb7/arabic-ocr): read Arabic text from scanned pages and photos on your own machine. It uses the same CER and WER definitions, so the numbers compare.
- [local-docs-ai](https://github.com/malik7mb7/local-docs-ai): ask questions about your documents on your own machine. Point it at the `.txt` transcripts that local-voice writes.

## Contributing

Bug reports and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before you start, and run `npm test` and `npm run readme:check` before you open a pull request. The tests run offline with a fake whisper-cli, a fake ffmpeg, a fake Piper and a fake server, so they need no engine. CI runs them on Ubuntu, macOS and Windows with Node.js 22 and 24, and transcribes one clip with a real whisper.cpp build on Linux; see [Limits](#limits) for what it does not cover. Examples of transcription mistakes are especially useful: please share only recordings and texts that you made yourself, never recordings of other people without their consent.

## Security

To report a security problem, do not open a public issue. Follow [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).

Made by [malik7mb7](https://malik7mb7.com/en/).
