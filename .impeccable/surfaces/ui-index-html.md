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

Multiplayer opens a game menu with the Lyric Editor’s action rows on the left and a schematic of race progress on the right. Public rooms, code entry, and hosting each have a separate screen under this menu. Back returns to the menu, and leaving a lobby returns to the screen that opened it. A brief transition follows pointer navigation and the lobby countdown emphasizes each beat. Keyboard navigation is immediate and reduced motion keeps the screens and countdown still. Public rooms list song, mode, difficulty, host, and player count. Code-only rooms stay off that list. Hosting starts with a bundled song and uses the existing radio treatment to choose room access and rank by points or finish time. The lobby shows song, difficulty, and who is ready. During a race, a compact ruled standings strip beneath the player shows each name and score alongside their lyric count during the race or their finish time after completing it. Lilac identifies the local player. Progress bars move briefly as completed lines arrive and change instantly with reduced motion. The lyric remains the largest element, and typing feedback uses the existing practice view.

## Song preview

The lyric view follows timed audio with one previous line, an enlarged lilac current line, and two upcoming lines. Lines shift vertically as playback advances. The wheel or focused arrow keys browse without changing playback, and Follow playback returns to the current cue. Reduced motion keeps cue changes still.

## Lyricsfile editor

Find lyrics uses the same radio treatment as difficulty selection. Loading a Lyricsfile places the editable YAML beside a preview in the editor’s input surface. At narrow widths the editor opens the Preview pane and keeps the YAML available under Lyricsfile source. The preview shows the next line before it plays and bolds the current word in lilac when timing is available. The timestamp returns to the displayed line.
