<p align="center"><img src="assets/favicon.svg" width="96" alt=""></p>

<h1 align="center">video-review</h1>

<p align="center">A Claude Code skill: mark up a video like a screenshot, leave notes at the exact moment, and Claude makes the changes.</p>

---

## What it does

- Opens any video in a local player (`localhost:4795`).
- Draw on it with a pen, circle, arrow or box: the video pauses and you type what to change.
- Or type (or dictate with Hex / Wispr Flow) in the box under the video, without marking anything: "zoom in on this shot".
- Paste reference images with ⌘V.
- Press **Copy notes** and paste them into the chat, under whatever else you want to tell Claude.
- Claude reads each note with its second, the exact frame, the screenshot with your mark and what sits under the mark, then edits.
- It answers inside the player: note done, or a question.

Everything runs on your machine. Nothing is uploaded.

## Requirements

| | |
| --- | --- |
| Agent | [Claude Code](https://claude.com/claude-code) (or any agent that reads `SKILL.md` skills) |
| Node | 18+ |
| ffmpeg + ffprobe | macOS `brew install ffmpeg` · Ubuntu/Debian `sudo apt install ffmpeg` · Windows `winget install Gyan.FFmpeg` |
| Browser | any (opens `localhost:4795`) |
| OS | macOS ✔ · Linux should work · Windows untested |

No dependencies, accounts or API keys.

To check your setup:

```bash
node ~/.claude/skills/video-review/scripts/review.mjs check
```

The agent runs this check itself the first time and tells you what is missing.

## Install

```bash
npx skills add mavsy11/video-review -g
```

Or by hand:

```bash
git clone https://github.com/mavsy11/video-review ~/.claude/skills/video-review
```

## Use

Ask your agent: *"let me mark up this video"*, *"let's review the render"*, *"read my video notes"*.

| Key | Action |
| --- | --- |
| drag over the video | mark (it pauses) |
| Enter | save the note |
| Space | play / pause |
| ← → | 2 s (with Shift, 10 s) |
| `,` `.` | frame by frame |
| P C A B | pen, circle, arrow, box |
| N | jump to the note box |

Notes are saved in `<video>.review/`, next to the video. Delete them one by one with the trash icon, or all done notes at once with **Clear**.

## License

MIT
