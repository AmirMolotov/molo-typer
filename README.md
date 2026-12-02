# Molo Typer

A Windows desktop typing game that follows your song’s timed lyrics.

## Run the app

Download and run the Windows **setup.exe** from [Releases](https://github.com/AmirMolotov/molo-typer/releases). It installs Molo Typer for your account and adds a Start menu shortcut. Setup needs internet access if Microsoft Edge WebView2 Runtime is missing. You can also extract the Windows ZIP and run `molo-typer.exe` directly.

From the project folder, run `cargo run` with Rust 1.88 or newer, the Windows C++ Build Tools with the Windows SDK, and the Microsoft Edge WebView2 runtime installed. Use `cargo test` to check the LRC parser and the embedded Rune matching rule.

To build the Windows x64 installer, run `powershell -File installer/build.ps1` from an x64 Windows Rust toolchain with Inno Setup 6 on your PATH. Pass `-Compiler "C:\path\to\ISCC.exe"` if needed. The installer is written to `target/release`.

## Play

1. Open **Lyric Editor** from the main menu to select an MP3 and paste or import its lyrics. The app fills in the title and artist from the MP3 tags when available. Review the names, add optional cover art, and select **Save to library** or **Save & export** in the lyric file’s format.
2. In **Song select**, choose a difficulty, select **Play**, and pick **Standard**, **Memory**, or **Listen**. Select **Preview** to hear the full song with highlighted lyrics. Use the seek bar, the 10-second skip buttons, or a lyric line to jump to a timestamp.
3. In **Standard**, type the lyric anywhere in the window. Correct characters brighten as you type. A blinking cursor marks your position, and the next two lyrics appear below it. The player shows elapsed and remaining time for the full song.
4. A correct line starts the next clip immediately. If the audio ends first, the app waits for you to finish typing. Click **Replay** or press **Esc** to hear the current clip again.
5. At the end, review your score, misses, accuracy, typing speed, time, and clean lines. Choose **Try again** or **Pick another song**.

The library stores your audio, lyrics, and optional cover art in the app’s local WebView2 profile at `%LOCALAPPDATA%\Molo Typer\WebView2`. Cover art can be PNG, JPEG, WebP, or GIF. MP3 tag detection uses [jsmediatags](https://github.com/aadsm/jsmediatags) under the BSD 3-Clause license.

With word-synced Lyricsfile lyrics, **Standard** highlights the word you’re hearing as you type. **Listen** shows the same timing during correction replays, after you submit your answer.

Select **Mini player** in a song preview to shrink the window. Use **Previous**, **Play/Pause**, or **Next** to control playback. **Full player** restores the window and lyric view at the current playback position.

## Memory and Listen modes

In **Memory**, start typing as soon as the lyric and audio begin. You can keep typing after the lyric disappears. In **Listen**, type as soon as the clip plays with the lyric hidden. The Memory preview and Listen clip last 0.5 to 2 seconds based on the lyric length. If a timed clip is shorter, Listen plays only the available audio. Press **Enter** or **Submit line** to check your answer and advance. An empty answer counts as a skipped line. Replay lets you hear the audio again.

If a submission has any mistakes, the app replays the full lyric’s audio while showing the comparison, then advances automatically. The active time shown at the end excludes these correction replays.

After the final line, the review shows the expected and typed lyrics using the selected difficulty’s rules. Missing text is struck through, extra text is underlined, and changed words highlight the differing characters. Word accuracy divides the number of correct words by the total of correct, changed, missing, and extra words.

## History

Open **History** from the main menu or Song select. Filter by song or view all songs. Expand a run to see its missed clips, the expected lyrics, and the answers you typed. **Play clip** replays that part of the song. Standard saves the incorrect text from each attempt you corrected.

Use **Clear song history** to erase the selected song’s history, or **Clear all history** to erase every run and saved answer. The audio, lyrics, and leaderboard records stay in your library. History begins with runs completed in the version that introduced it.

## Manage your library

Open **Library** from the main menu or Song select to see your songs, artists, and dates added. Songs saved before date tracking show **Unknown**.

Open **Lyric Editor** and choose a local MP3, a saved song, or the current draft. Use **Up** and **Down** to move through the menu and **Enter** to select. The editing workspace keeps the waveform, lyrics, and timing controls on one screen. Hover over the waveform and scroll to zoom. Shift+scroll pans the zoomed timeline, and **Fit** shows the whole song again. Click a timed line to seek directly to it.

Paste the whole song or import an LRC or plain-text file. Press **Space** to play or pause in the workspace and **Shift+Space** to type a space in the lyrics box. Outside the text box, press **V** to set the current line’s time and advance, or tap **Left** and **Right** to seek by five seconds. Holding an arrow jumps progressively farther. Use **Ctrl+Enter** to sync while typing, and **−0.1s** and **+0.1s** to fine-tune a timestamp. **Save & export LRC** saves the lyrics to the library and writes an `.lrc` file to a location you choose.

During playback, the current timed line is highlighted and centered in **Sync lines**. Right-click a line to choose **Remove time** or **Delete line**. Press **Ctrl+Z** immediately after either action to undo it.

After opening a local MP3, choose **Find lyrics** to search [LRCLIB](https://lrclib.net/docs) by title and artist. Select **Lyricsfile (.lyricsfile.yaml)** to find Lyricsfiles, or import one from disk with **Import lyrics**. Pick the version that matches your recording. When the file includes word timings, the current word appears in bold in the editor preview and the library’s song preview. Use **Save & export Lyricsfile** to write the YAML with its word timings to disk.

In **Song details**, select **Find song details** to search [MusicBrainz](https://musicbrainz.org/) using the title and optional artist. Pick a recording to add its title, artist, and available [Cover Art Archive](https://coverartarchive.org/) image. You can also label lyrics in one or more languages (for example, `en, fa`). Language labels appear in the library and carry over in song bundles.

Select one or more songs and choose **Export**. Pick a name and folder for the `.molobundle` file, then select **Save**. Saving the bundle makes the selected songs read only in your library. Choose **Import bundles** to add songs from one or more of those files. A bundle includes the MP3, timed lyrics, optional cover art, song details, and any known date added. Imports add copies to your library and retain the addition date from the bundle when available.

Select one or more songs and choose **Delete selected** to remove them and their scores from the library. Confirm the deletion in the dialog.

## Difficulty and scoring

| Difficulty | Playback | Typing |
| --- | --- | --- |
| Easy | Original speed | Type lowercase letters and spaces. Punctuation, symbols, and digits are removed. |
| Normal | Original speed | Type the lowercase lyric with parenthetical text removed. Lines made entirely of parenthetical text are skipped. |
| Hard | Original speed | Match the original capitalization. |

The app collapses repeated whitespace in lyrics and uses standard Backspace in all modes. The player shows the estimated BPM when the song has a detectable beat. Saved songs keep the estimate in the library. Older saved songs get an estimate the first time you open them in this version.

Each completed clip earns 100 points. A clean clip earns 15 extra points per consecutive clean clip, up to 75. Matching the lyric before its first uninterrupted playback ends earns another 25 points. WPM updates when you type and uses five correct characters per word.

Misses count newly entered characters that differ from the lyric at that position. Corrections leave earlier misses in the run total. Accuracy is the percentage of newly entered characters that matched.

Open **Leaderboards** under a saved song, then choose **Standard**, **Memory**, or **Listen**. Each board uses the selected difficulty. Standard ranks points and finish time. Memory and Listen rank word accuracy and active time, with automatic correction replays excluded. Each board shows the best five and fastest five completed runs. Standard results recorded under earlier difficulty rules appear under **Previous rules**.

## LRC format

```text
[00:03.20]First lyric
[00:07.50]Second lyric
[00:11.00]
```

A timecoded blank line ends the preceding clip. The final lyric plays to the end of the audio when it has no later timestamp. The parser also handles multiple timestamps on one line and a global `[offset:...]` in milliseconds.

## Song bundles and multiplayer

In **Library**, select songs and choose **Export selected** to save a `.molobundle`. The current format compresses the original files without re-encoding them and verifies the archive and each song with SHA-256 when imported. Bundle songs are read only and importing the same song again skips its existing library entry. Older bundle files can still be imported. Earlier app versions didn't record where their saved songs came from, so reimport the original bundle to add verified, read-only entries.

1. Save a multiplayer username in **Settings**.
2. Open **Multiplayer → Host a race** and pick a bundled song, difficulty, and ranking rule. Choose Points for the highest score or Time for the fastest finish. Import or export a bundle in **Library** to make its songs available for hosting.
3. Choose **Public** to list the room under **Browse public rooms**, or **Code only** to keep it off the list and share the six-character code. Guests enter it under **Join with a code**. Players need the same MP3 and timed lyrics in their local library.
4. Start the race once everyone has joined. The standings show progress and points for each player. Points rooms rank by score. Time rooms put finishers first and rank them by elapsed time. Rooms support up to eight players.

The Rust race server holds rooms in memory for up to 90 minutes. It receives usernames, song identifiers and metadata, and progress. Audio and lyrics stay on each player's computer. A server restart closes its rooms. Scores come from each player's app.

Run `cargo run --locked -p molo-typer-race-server` for local development. Set `MOLO_TYPER_LOCAL_RACE_PORT=8080` before starting the desktop app to use that server. Use `deploy/Dockerfile` to build the Linux server. The Kubernetes deployment downloads the server from the matching GitHub Release and checks its SHA-256 before starting. Update the release URL and checksum together when deploying a new server build.

In a song preview, the lyrics follow the audio with one previous line, the highlighted current line, and two upcoming lines. Scroll over the lyrics to browse, or focus the lyric view and press Up or Down. Choose **Follow playback** to return to the current lyric, or select a visible lyric to seek to it.
