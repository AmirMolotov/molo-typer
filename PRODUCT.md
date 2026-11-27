# Product

<!-- impeccable:product-schema 1 -->

## Platform

Windows desktop, confirmed. The app opens in its own window.

## Stack

Rust with embedded Rune for the lyric-match rule. A native window hosts a local HTML, CSS, and JavaScript interface. Build the interface directly in code, as requested.

## Product Purpose

Practice typing with a song. The setup screen requires a local MP3 and its timed LRC file. Matching a lyric starts the next timecoded clip immediately.

## Capabilities and Constraints

The current lyric is visible in large, muted type. Matching characters brighten in order as the user types anywhere in the app window. A smaller, read-only line shows what the user has typed and marks the insertion point with a caret. The song library stores a local copy of both files under the song and artist names the user enters.

Players choose Normal for lowercase lyrics or Hard for the original capitalization. Both use the song’s original speed and standard Backspace. Repeated lyric whitespace collapses to a single space. The player displays an estimated BPM when it detects a steady beat. Completing clips earns points, with bonuses for clean streaks and matching a line before playback pauses. WPM updates with each keystroke. Each saved song has local leaderboards for highest score and fastest finish in each difficulty.
