# Speaking a message

The user taps the microphone in the message box and speaks. The words come while they talk, and stay in the message box until they send them.

## Sub-features

- `agree`: before the first time, the message box says where the voice goes.
- `words`: what may still change is lighter. After a pause it becomes the finished text, with slips of the tongue corrected.
- `end`: ✓ or Enter. The text is behind what was typed, with the cursor at its end. × or Esc forgets it.
- `lost`: the line may break at any moment. No words are lost, and none come twice.
- `leave`: going to another screen ends it and keeps the text, and keys on that screen do nothing to the message.
- `call`: a call takes the microphone, and the text is kept.

## Driving it

Preconditions: `up.sh`, an `LLM_API_KEY` of Sarvam, `say` of macOS and ffmpeg.

- `drive.mjs speak` covers all of them in a browser, with the real Dictate. `WIDTH`, `HEIGHT` and `THEME=dark` change the screen.
- `cd server && npm run eval:dictate -- [part of a case's name]` covers the languages, single words and sound that comes all at once. On 28 December 2026 it got 19 of 19.
- `src/dictation/dictation.spec.ts` in the server and `src/lib/dictation/session.test.ts` in the app cover what goes wrong, with pretend lines.

## Gotchas

- As in a call, the page gets a recording in place of the microphone. A real microphone, and the apps for phones, need a person with a device.
