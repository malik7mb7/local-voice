# Changelog

All notable changes to local-voice are listed here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [0.1.0] - Unreleased

### Added

- `transcribe`: Arabic and English speech to text with whisper.cpp on this machine (`whisper-cli`, or a `whisper-server` on the same machine). Reads WAV, MP3, FLAC and OGG; M4A, MP4, WebM, AAC and AMR through a local ffmpeg. Output as text, JSON with timed segments, SRT or WebVTT.
- `subtitles`: SRT or WebVTT again from a JSON transcript, with other line lengths.
- `clean`: Arabic post-processing for any text: direction marks, spacing, digits, search normalization, and removal of phrases Whisper repeats in a loop.
- `speak`: text to a WAV file with Piper on this machine.
- `bench`: character and word error rates on a folder of recordings with their true texts, and invented words on clips with no speech.
- `doctor`: checks that whisper-cli and the model (or the server), ffmpeg and Piper are ready.
- Subtitles: lines split at word boundaries, a right-to-left mark where an Arabic line would otherwise start left-to-right, `&` `<` `>` escaped in WebVTT, a UTF-8 BOM in SRT.
- A made-up test set of 16 synthesized clips, with measured results in `docs/ACCURACY.md`.
- whisper-server addresses are limited to this machine; redirects and Node.js proxy mode (`NODE_USE_ENV_PROXY` with `HTTP_PROXY`) are refused, so recordings are not sent off the machine.
- Audio is copied to a plain temporary name, because whisper-cli on Windows cannot open paths with Arabic letters. Temporary folders are removed on Ctrl+C and SIGTERM. `LOCAL_VOICE_TEMP` chooses the folder.
