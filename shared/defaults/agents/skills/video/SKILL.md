---
name: video
description: Make a narrated or kinetic video from script to reviewed versions — one script file drives the voice, the cues every animation is cut to, the captions and the checks, whatever tool draws the picture (fframes, an own HTML page, HyperFrames, a kinetic film, brag, or prompts for Kling and Higgsfield). Use for "faz um vídeo explicando X", "teaser", "vídeo de lançamento", "/video", choosing between video tools, or notes on a version ("a cena 2 tá rápida", "legenda errada", "regrava a voz").
compatibility: Requires `bun` and `ffmpeg`; a Chromium to render an HTML page; an ElevenLabs key for the voice.
metadata:
  kind: workflow
---

# Video

A film is cut to its voice. Fix the words, and the timing, the captions and the cues follow from one file; start from the picture, and every change of a sentence breaks it. So the order is script, voice, picture, review, in small **versions** the owner can watch early.

The kit is `bun <this skill's folder>/scripts/video.ts`, run from the video's folder; below it is `video`. Its header lists every command and the fields of `script.json`.

## Steps

1. **Settle the job**: who watches, what they should know or do after, length, language, where it plays (16:9, 9:16), and voice or none. Ask only what the request leaves open.
2. **Pick the tool** with `references/tools.md`, by the kind of video. Say which and why in one line.
3. **Write the script**: `video init`, then the scenes, following `references/script.md`. Read it as the viewer: the problem comes first and every number has a source. Show the text to the owner before spending on voice or picture.
4. **Time it**: `video narrate`. Without a key it writes silence with estimated times, enough to build and review the picture. With the key it records only the scenes whose words changed, and charges for them: `--dry` first, and record once the text is settled. Then `video listen`.
5. **Draw.** Every movement starts at a cue read from `audio/timeline.json`; a time typed by hand goes stale at the next edit. For an own page, look at `video stills <page> cues` until the frames are right, and only then `video render`.
6. **Check**: `video check out/vN.mp4`, on a video from any tool. Look at the contact sheet and the cue frames yourself, as `references/review.md` says.
7. **Show it**: `video add out/vN.mp4 --note "<what changed>"` writes the page with the latest version on top. Open it for the owner from the first watchable version, silent or not.
8. **Revise** from their notes and the council's. One round changes what was asked, in a new `vN`; older versions stay.

## Rules that hold for every tool

- The words on screen and the words in the ear agree. Captions are on unless the owner says otherwise.
- Loudness near -16 LUFS with peaks under -1 dBTP; music about 12 dB below the voice.
- Paid steps (voice, music, generated clips) are named with their cost before the first one, and a refused or missing key is reported, not worked around.
- Videos, audio and renders stay out of a code repository's history: the project's own folder, a media repository or Git LFS. The script and the picture's source are what gets committed.
- An artifact page takes 32 MiB per file. A larger video needs a lighter copy (`-crf 26`) or stays local.

## Done when

- `video check` reports no problem, or each one left is explained.
- You looked at every cue frame of the final version, and `listen` ran on the final voice.
- Every number spoken or shown has its source.
- The owner has the page with the final version on top.

## References

- `references/tools.md`: which tool for which video, what each needs, music, and the prompt for generated footage.
- `references/script.md`: story, pace, cues, pronunciation and recording.
- `references/review.md`: your own pass, the council's brief, the owner's notes.
- `references/film.html`: the starter page `init` copies.
