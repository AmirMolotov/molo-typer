---
version: 1
slug: "ui-index-html"
primary_target: "ui/index.html"
related_targets: ["ui/style.css","ui/app.js"]
---

# Typing practice

Mode: Operate. The setup view opens saved songs or pairs a new MP3 with its LRC. The practice view supports typing from anywhere in the window.

## Direction contract

**Thesis** Each line is a large typographic target. The audio waveform gives the user a view of the clip while the lyric stays the focus.

**Own-world** Graphite and muted violet surfaces, lilac for the play control and the active cue, and crisp, lightly rounded controls. Use Barlow for the large lyric and Windows UI typography for controls.

**Story** Set a difficulty, then open a saved song or provide both files. The player shows the estimated tempo. Typing anywhere updates the large cue, the smaller transcript, and WPM. A matching lyric starts the next clip immediately. The score strip shows points, clean streak and the saved best for the selected mode. The practice footer reveals each earned reward.

**First viewport** A compact masthead and a progress indicator frame one practice panel. Its lyric cue is the largest text in the window. The signature interaction lights the correct prefix and marks the first mismatch while later letters stay muted.

**Form** Code-led as requested. The large dim-to-bright typing cue and native window come directly from the user's direction.

**Finish** unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Multiplayer extension

The lobby uses the existing setup column, field labels, and actions. Public rooms list song, mode, difficulty, host, and player count. Code-only rooms stay off that list. Hosting starts with a bundled song and uses the existing radio treatment to choose room access. The lobby shows song, difficulty, and who is ready. During a race, a compact ruled standings strip beneath the player shows each name, completed lyric count, and score. Lilac identifies the local player. Progress bars move briefly as completed lines arrive and change instantly with reduced motion. The lyric remains the largest element, and typing feedback uses the existing practice view.
