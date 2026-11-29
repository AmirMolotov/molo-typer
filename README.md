# Molo Typer

A Windows desktop typing game that follows your song, one LRC timestamp at a time.

## Run the app

Download the Windows ZIP from [Releases](https://github.com/AmirMolotov/molo-typer/releases), extract it, and open `molo-typer.exe`. The app uses the Microsoft Edge WebView2 runtime.

From the project folder, run `cargo run` with Rust 1.88 or newer, the Windows C++ Build Tools with the Windows SDK, and the Microsoft Edge WebView2 runtime installed. Use `cargo test` to check the LRC parser and the embedded Rune matching rule.

## Play

1. Open **Lyric Editor** from the main menu to select an MP3 and paste or import its lyrics. The app fills in the title and artist from the MP3 tags when available. Review the names, add optional cover art, and select **Save to library** or **Save & export LRC**.
2. In **Song select**, choose a difficulty and select **Play**. Select **Listen** to hear the full song while following the highlighted lyrics. Use the seek bar, the 10-second skip buttons, or a lyric line to jump to a timestamp.
3. Type the lyric anywhere in the window. Correct characters brighten as you type. A blinking cursor marks your position, and the next two lyrics appear below it. Both **Play** and **Listen** show elapsed and remaining time for the full song.
4. A correct line starts the next clip immediately. If the audio ends first, the app waits for you to finish typing. Click **Replay** or press **Esc** to hear the current clip again.
5. At the end, review your score, misses, accuracy, typing speed, time, and clean lines. Choose **Try again** or **Pick another song**.

The library stores your audio, lyrics, and optional cover art in the app’s local WebView2 profile at `%LOCALAPPDATA%\Molo Typer\WebView2`. Cover art can be PNG, JPEG, WebP, or GIF. MP3 tag detection uses [jsmediatags](https://github.com/aadsm/jsmediatags) under the BSD 3-Clause license.

## Manage your library

Open **Library** from the main menu or Song select to see your songs, artists, and dates added. Songs saved before date tracking show **Unknown**.

Select **Edit lyrics** beside a saved song to open it in the Lyric Editor. Paste the whole song or import an LRC or plain-text file. Select a line, play or seek on the waveform, and choose **Set time & next** or press **Ctrl+Enter** when the line starts. **Go to time** returns to a marked line. Use **−0.1s** and **+0.1s** to fine-tune its timing. **Save & export LRC** writes an `.lrc` file to a location you choose and saves the lyrics to the library.

Expand **Find a song on YouTube** in the Lyric Editor, search by song or artist, then choose **Import** next to a result. This requires [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation), `ffmpeg`, and `ffprobe` on PATH. If requested, yt-dlp converts available captions for the chosen language to LRC. Captions can include speech and may need editing. Leave the language blank for MP3 only. For YouTube playback support, see the [yt-dlp dependency notes](https://github.com/yt-dlp/yt-dlp#dependencies).

If YouTube asks you to sign in, expand **Use a signed-in YouTube session**, choose a Netscape-format `cookies.txt` exported from your own YouTube session, and select **Retry import**. Molo Typer gives yt-dlp a temporary copy containing only YouTube cookies for the audio and caption requests. Use **Remove session** to clear the selected file. Follow the [yt-dlp guide to exporting YouTube cookies](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies).

Select one or more songs and choose **Export**. Pick a name and folder for the `.molobundle` file, then select **Save**. Choose **Import bundles** to add songs from one or more of those files. A bundle includes the MP3, timed lyrics, optional cover art, song details, and any known date added. Imports add copies to your library and retain the addition date from the bundle when available.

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

Open **Leaderboards** under a saved song to see the top five scores and five fastest finishes for the selected difficulty. Finish time runs from the start of the first clip until the last lyric is complete. It includes playback, pauses, replays, and corrections. The leaderboards keep completed runs locally. Runs recorded under the old difficulty rules appear under **Previous rules**.

## LRC format

```text
[00:03.20]First lyric
[00:07.50]Second lyric
[00:11.00]
```

A timecoded blank line ends the preceding clip. The final lyric plays to the end of the audio when it has no later timestamp. The parser also handles multiple timestamps on one line and a global `[offset:...]` in milliseconds.
