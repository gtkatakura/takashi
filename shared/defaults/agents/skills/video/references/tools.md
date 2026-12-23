# Which tool draws the picture

| The video is | Use | Why |
| --- | --- | --- |
| A long explainer with many review rounds | **fframes** (skill `fframes-video`) | Fastest render by far, exact frames, ducks music in code. Rust and SVG; the setup is the cost |
| An explainer full of HTML, code, data or an existing page | **Own page**: `film.html` + `video render` | One file, any CSS, nothing to install beyond a Chromium and ffmpeg |
| Charts and cards by someone who prefers GSAP | **HyperFrames** | Timeline tooling and a lint for reading time |
| A 10 to 30 s teaser with a beat | **Scenario kinetic film** (skill `scenario-kinetic-film`) | Most energy: 3D type, whips, blur. Abstract for a technical story, and minutes per render |
| A short launch clip made from the repository itself | **brag** | Reads the project and drafts the pitch. It is instructions only: the agent writes the renderer |
| Filmed-looking scenes, people, places | **Kling, Higgsfield** or similar | Generated footage: write the prompt, the owner runs it and pays |

Measured once, on one 32-core machine, for the same 12 s 1080p clip (December 2026): fframes 2.4 s, HyperFrames 14.5 s, kinetic film 2 min 20 s, brag 2 min 29 s with browser stalls. Treat them as an order of magnitude.

Two tools in one film is fine: a kinetic opening on an fframes explainer. Voice, timeline and captions come from `script.json` in every case.

## Before installing one

- brag and HyperFrames go in the video's project only, never globally. Check the current install line in their own README.
- HyperFrames loads GSAP from a CDN when it renders and keeps telemetry in `~/.hyperframes/config.json`: say so to the owner. Its cloud and desktop need an account; local rendering does not.
- The kinetic film's music and effects come from Scenario with paid credits: price it with a dry run and ask first.
- brag's drafts oversell. Hold its end card to the same sources as any other line.
- For fframes, the global instructions point to a setup note with the pins that build on this machine.

## Reading the timeline from another tool

`audio/timeline.json`: `duration`, `scenes[]` with `id`, `start`, `end`, `next`, `cues` (name to second), `words`, and `captions[]` as `[text, start, end]`. Every time is in seconds from the start of the film. Generate the tool's own constants from it on each build, so a re-recorded scene moves the picture by itself.

## Own page

`video init` writes `film.html`: open it in a browser to play and scrub, and see its comments for the contract. `render(t)` is a pure function of `t`; the kit refuses a page that is not. Bring fonts and images as local files.

## Music

Under a voice, music sits about 12 dB lower and ends with the last frame. Check the licence and credit it.

```bash
ffmpeg -i out/v1.mp4 -stream_loop -1 -i music.mp3 -filter_complex \
  "[1:a]volume=-14dB[m];[m][0:a]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=400[d];[0:a][d]amix=2:duration=first:normalize=0,loudnorm=I=-16:TP=-1.5[a]" \
  -map 0:v -map "[a]" -c:v copy -c:a aac -b:a 192k -shortest out/v1-music.mp4
```

## A prompt for generated footage

Write one prompt per clip, in English, and give the owner the text to paste:

```
[Length] s, [16:9 | 9:16], [style: live action, 35 mm, natural light | flat animation …].
Characters: A, [age range, clothes, one feature that stays]. B, […].
Place: […].
0-3 s: [who does what]. Camera: [one move].
3-7 s: […]. Camera: […].
7-10 s: [the image it ends on].
Sound: [ambience, effects, a line of dialogue in quotes with its language].
Avoid: text on screen, extra people, cuts inside a shot.
```

One action and one camera move per shot, and characters described again in every clip: models forget between generations. Real people, brands and voices need their owner's permission.
