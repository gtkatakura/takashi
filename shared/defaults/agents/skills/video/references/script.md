# Script and voice

The script decides the video. A weak one costs a full round of picture and voice to discover, so it is settled first.

## Story

- Open on the viewer's problem with one real number, before any name or solution. End by answering the question the opening asked.
- Show the thing working (a real run, a real screen) before explaining its inside.
- One new idea per sentence, and each on screen before the next arrives.
- Real examples from real projects. A toy example is called one.
- Every number has a `source` in `script.json`: file and line, command or link. Say when it comes from one machine or one case.
- Name the trade-off that went against you. Use figures the viewer can act on: "every release is checked against X" over "208 of 208 cases".

## Words for the ear

- Aim for 150 to 170 words a minute, pauses included. Faster is tiring, slower drags. To make room, cut words: slowing the voice changes its character.
- About 0.4 s (`[p0.4]`) where the viewer must look before going on, and about 1 s (`hold`) between scenes.
- Write numbers and symbols the way they should be read. Put the spoken form under `say` when the caption should show the written one.
- Acronyms go in plain (`npm`, `CVE`). Hyphens (`C-V-E`) make the voice spell slowly.
- Foreign terms inside another language are where voices fail: list them, listen to them first, and respell the bad ones under `say`.

## Cues

Put `{name}` right before the word that should make something happen. The rule the picture follows: what the voice names lights up at that instant, and nothing lights up unnamed. A scene with a noun and no cue is a scene where the viewer looks for what you mean.

## Recording

- `narrate --dry` shows the scenes and the characters about to be charged. Settle the text with silence first (`narrate` without a key).
- Each scene is one take, kept by its own words, voice and seed: fixing one sentence re-records one scene. The same words read badly: change `seed`.
- Keep one voice for a series, and its id and settings in the project.
- The key is `ELEVENLABS_API_KEY`, set for the one command by the owner's secret manager. It stays out of files, logs and arguments.
- `listen` after every recording: it catches the swallowed word and the mispronounced name you stop hearing.
