---
name: Molo Typer
description: A Windows typing practice studio for timed lyrics.
colors:
  accent: "#d1b2ff"
  accent-hover: "#e5d3ff"
  accent-ink: "#251634"
  background: "#15141a"
  panel: "#1d1b24"
  player-background: "#17151e"
  ink: "#f3eefb"
  muted: "#a8a0b4"
  lyric-muted: "#796e8a"
  line: "#36313e"
  progress-past: "#9e7acb"
  waveform-unplayed: "#625671"
  subtle-hover: "#322a3d"
  primary-disabled: "#322b3d"
  file-border: "#51465e"
  file-hover: "#262031"
  key-border: "#554961"
  error: "#ffadb0"
  success: "#b9efc6"
typography:
  display:
    fontFamily: 'Barlow, "Segoe UI", sans-serif'
    fontSize: "3.9rem"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "-.028em"
  display-narrow:
    fontFamily: 'Barlow, "Segoe UI", sans-serif'
    fontSize: "3rem"
    fontWeight: 700
    lineHeight: 1.12
    letterSpacing: "-.028em"
  track-title:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: ".95rem"
    fontWeight: 650
  page-title:
    fontFamily: 'Barlow, "Segoe UI", sans-serif'
    fontSize: "2.6rem"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-.025em"
  page-title-narrow:
    fontFamily: 'Barlow, "Segoe UI", sans-serif'
    fontSize: "2.1rem"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-.025em"
  body:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: ".875rem"
  transcript:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: "1.12rem"
    lineHeight: 1.5
  setup-body:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: ".95rem"
  library-title:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: "1.08rem"
    fontWeight: 700
  song-name:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: ".9rem"
  setup-field-label:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: ".82rem"
    fontWeight: 600
  shortcut:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: ".7rem"
  primary-action:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: ".86rem"
    fontWeight: 700
  status:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: ".8rem"
  label:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: ".8rem"
    fontWeight: 600
  file-action:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: ".78rem"
    fontWeight: 600
  score:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: "1.18rem"
    lineHeight: 1.08
    fontWeight: 700
  score-narrow-label:
    fontFamily: '"Segoe UI", system-ui, sans-serif'
    fontSize: ".73rem"
    fontWeight: 600
rounded:
  studio: "15px"
  source: "12px"
  brand: "8px"
  control: "6px"
  key: "4px"
  step: "3px"
  brand-bar: "2px"
spacing:
  gutter: "36px"
  gutter-narrow: "18px"
  practice-inset: "32px"
  practice-inset-narrow: "19px"
  setup-instruction-gap: "27px"
  cue-gap: "16px"
  grid-gap: "15px"
  grid-gap-narrow: "8px"
components:
  studio:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.studio}"
  player:
    backgroundColor: "{colors.player-background}"
    padding: "17px 25px"
  play:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    size: "43px"
  play-hover:
    backgroundColor: "{colors.accent-hover}"
  lyric:
    textColor: "{colors.lyric-muted}"
    typography: "{typography.display}"
  lyric-matched:
    textColor: "{colors.ink}"
  lyric-mismatch:
    textColor: "{colors.error}"
  transcript:
    textColor: "{colors.muted}"
    typography: "{typography.transcript}"
  transcript-mismatch:
    textColor: "{colors.error}"
  transcript-caret:
    backgroundColor: "{colors.accent}"
    width: "2px"
    height: "1em"
  setup-field:
    backgroundColor: "{colors.player-background}"
    textColor: "{colors.ink}"
    typography: "{typography.song-name}"
    rounded: "{rounded.brand}"
    padding: "8px 11px"
  secondary-action:
    textColor: "{colors.ink}"
    typography: "{typography.setup-field-label}"
    rounded: "{rounded.brand}"
    padding: "0 12px"
  difficulty-option:
    textColor: "{colors.muted}"
    typography: "{typography.setup-field-label}"
    rounded: "{rounded.control}"
    height: "33px"
  difficulty-selected:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
  score:
    textColor: "{colors.accent}"
    typography: "{typography.score}"
  score-reward:
    textColor: "{colors.success}"
    typography: "{typography.setup-field-label}"
  progress:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
  progress-step:
    backgroundColor: "{colors.line}"
    rounded: "{rounded.step}"
    height: "3px"
  progress-step-past:
    backgroundColor: "{colors.progress-past}"
  progress-step-current:
    backgroundColor: "{colors.accent}"
  replay:
    textColor: "{colors.muted}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "7px 9px"
  change-files:
    textColor: "{colors.accent}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "7px 9px"
  subtle-hover:
    backgroundColor: "{colors.subtle-hover}"
    textColor: "{colors.ink}"
  start-practice:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    typography: "{typography.primary-action}"
    rounded: "{rounded.brand}"
    padding: "0 16px"
    height: "42px"
  start-practice-hover:
    backgroundColor: "{colors.accent-hover}"
  start-practice-disabled:
    backgroundColor: "{colors.primary-disabled}"
    textColor: "{colors.muted}"
  source:
    rounded: "{rounded.source}"
    padding: "12px 14px"
  file-control:
    textColor: "{colors.ink}"
    typography: "{typography.file-action}"
    rounded: "{rounded.control}"
    padding: "0 10px"
  file-control-hover:
    backgroundColor: "{colors.file-hover}"
---

# Molo Typer Design System

## Overview

**Creative North Star** “The lyric lights up”

The lyric is the largest thing in the Windows practice window. While the user listens and types, each correct character turns bright in place. The pale underline marks the next character. A smaller transcript shows what the user typed and its lilac caret tracks the insertion point.

The window opens on file setup with the saved song library directly below it. Graphite surfaces and lilac actions carry across setup and practice. Barlow gives the lyric and page title their weight, and Segoe UI carries the transcript and controls.

**Key Characteristics**

- One large lyric with in-place typing feedback.
- A smaller read-only transcript directly beneath the lyric.
- Dark graphite and violet surfaces with a lilac playback control.
- Compact, keyboard-accessible controls and native file pickers.

## Colors

### Primary

- **Lilac** (`accent`) marks Start practice, play, the reached portion of the waveform, the current progress segment, the next character, and keyboard focus. Filled lilac actions lighten on hover and use deep violet ink for text or glyphs.

### Neutral

- **Graphite** (`background`) forms the window canvas. The muted violet practice surface (`panel`) and darker player strip (`player-background`) are separated by thin violet rules (`line`).
- **Pale ink** (`ink`) carries the matched lyric and primary text. Soft gray-violet (`muted`) carries the transcript, status, and metadata. The dimmer lyric tone (`lyric-muted`) is reserved for the large untyped text, where it has approximately 3.57:1 contrast on the practice panel.
- **Waveform violet** (`waveform-unplayed`) marks upcoming audio. The brighter past-step tone (`progress-past`) identifies completed clips in the segmented indicator.

Warm pink (`error`) pairs with corrective text and a positional marker on the lyric. It also marks the incorrect stretch of the transcript and colors file and playback error messages.

Mint (`success`) is reserved for earned points and their bonus breakdown.

**The Typing Cue Rule.** Brighten the matched prefix, underline the next character, and keep the rest of the lyric dim.

## Typography

Use bundled Barlow 700 for the display lyric (3.9rem, 1.12 line height) and page title (2.6rem, 1.05 line height). Both roles use slightly tightened tracking. At narrow window widths, the lyric is 3rem and the title is 2.1rem.

Segoe UI, backed by the system UI stack, carries supporting copy, buttons, track details, and status. The transcript uses 1.12rem type with a 1.5 line height. Progress counts and playback time use tabular numerals.

## Layout

The header and main column share a 1000px cap and 36px side gutters. The centered 660px entry view pairs the file cards and metadata fields in two columns. Status sits beside the setup actions, and a ruled song list follows. In the practice view, title and instructions sit opposite the progress counter. The studio stacks the player, cue, and footer. The cue centers the lyric and transcript together in a 270px minimum area with 32px side insets and a 16px gap between the two text blocks.

At 700px and below, use 18px outer gutters, a shorter header, and 19px practice insets. The cue area has a 185px minimum height and grows for wrapped text. The waveform moves to a full-width second row, and the file cards stack. Preserve spacing and directional flow in both text blocks as they wrap.

## Elevation & Depth

Tonal layering and one-pixel borders define depth. The darker player strip sits inside the violet studio, and the file cards share the surrounding graphite canvas. Controls respond to hover by changing fill or border color.

## Shapes

Use rounded rectangles for the studio (15px), file cards (12px), and compact actions (6px). The brand mark and Start practice use 8px corners. The filled circular play button has a 43px square footprint. Progress segments and shortcut badges use smaller corners.

## Components

- **Player.** The play/pause icon and accessible name follow playback state. Track name and source, a waveform from the current clip, and elapsed/total time sit beside the control. Time remains available as text while the canvas is hidden from assistive technology.
- **Tempo.** A compact lilac label beneath the artist shows the estimated BPM. The saved song row puts the estimate beside the artist.
- **Lyric surface.** Printable keys reach a visually hidden textarea through the practice window. It has an accessible label, is linked to the status, and receives focus when typing begins. The visible lyric uses automatic text direction and preserves spaces, including where the next-character underline moves across a wrap. A first mismatch keeps the target character visible and underlines it in pink. Extra input puts a pink vertical marker after the bright line. Both states set the textarea’s invalid state and give a recovery instruction in the live status.
- **Transcript.** The smaller line beneath the lyric shows the typed text and colors characters from the first mismatch onward in pink. A 2px lilac caret follows the insertion point. It blinks once a second and stays steady with reduced motion. Clear the typed text when a new clip starts and remove the caret when the session ends. The labeled textarea supplies the typed value to assistive technology.
- **Progress.** Keep the clip count visible as text. With up to 24 clips, segments show past, current, and upcoming clips. Longer sessions use one meter. The graphic is hidden from assistive technology.
- **Replay and track changes.** The practice footer pairs Replay with Esc. On completion the lyric reads “Track complete.”, the footer action becomes Restart, and focus moves to that button. Choose another track stops playback and returns focus to the setup heading.
- **File setup.** Each outlined card shows a file type, its format or filename, and a compact Choose MP3 or Choose LRC action. Each chooser wraps a native file input with an explicit accessible name. Long filenames truncate visually and remain available on hover. File feedback uses a live status beside Start practice, which stays disabled until both selections are present. A successful load opens practice and plays the first clip.
- **Song library.** Song name and Artist name label the two text fields above Save song. Save song requires both files and both names. The library lists songs by title and artist. Each row has its own Practice action, which opens the saved pair from the first clip.
- **Difficulty.** A keyboard-accessible radio group uses a lilac fill for the selected mode. The explanation beneath it states the capitalization rule. A saved song uses the selected mode and shows its current best score.
- **Scoring.** The strip between playback and the lyric shows score, clean streak, live WPM, and the saved best. A matching lyric starts the next clip immediately. Newly earned points rise into the footer in a tinted label while the total scales up. The lyric shakes once when input first becomes incorrect. Reduced motion keeps the same feedback in text and color.
- **Leaderboards.** Each saved song expands to two ranked lists for the selected difficulty. Highest score leads with points and Fastest finish leads with elapsed time. Both show the other value alongside it. The finish status includes total time and names a new personal record.

**The Keyboard Focus Rule.** Keep the 2px lilac outline with a 4px offset for keyboard-focused buttons and file choosers. Preserve Space activation when those controls have focus. In Windows forced colors, use GrayText for the untyped lyric, CanvasText for the matched lyric, Highlight for the underline, and ButtonText for the play and brand glyphs.

See the view structure in `@ui/index.html`, styling in `@ui/style.css`, and interaction states in `@ui/app.js`.

## Do's and Don'ts

- Let the large lyric show progress and the smaller transcript show what the user typed.
- Keep both file selectors on the entry view and start practice only after the MP3 and LRC are ready.
- Pair the mismatch marker with a short instruction that tells the user how to recover.
- Keep time and progress readable as text alongside their graphics.
- Give secondary actions compact outlines or text treatments.
