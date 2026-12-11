# Copied from arabic-kit

`text.js` is copied without changes from [arabic-kit](https://github.com/malik7mb7/arabic-kit), commit `3571a88`, file `js/text.js`. Only the first comment line was added.

local-voice uses it for:

| Export | Use |
|---|---|
| `normalize` | The `--normalize` option and the "normalized" error rates in `bench` |
| `toLatinDigits`, `toArabicDigits` | The `--digits` option |
| `BIDI_MARKS` | Removing invisible direction marks from transcripts |

arabic-kit is MIT licensed, by the same author. The file is copied, not installed, so that local-voice keeps zero dependencies.
To update it, copy `js/text.js` from a newer arabic-kit release, keep the first comment line, and run `npm test`.
