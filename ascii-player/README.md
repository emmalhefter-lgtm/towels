# ASCII Player

Plays any video as moving, full-colour ASCII art right in the terminal, like the
`ascii_player.py` TikTok. Every frame is rebuilt from characters (`.:-=+*#%@$`),
coloured pixel by pixel, with `- \ | /` traced along the edges.

`Renderer.convert()` and `draw()` are the code from the video, line for line,
and they sit on the same line numbers (259–337) in `ascii_player.py`.

## Run it

### Mac

Open **Terminal** (press Cmd + Space, type `Terminal`, press Enter), paste this
line and press Enter:

```
cd /tmp && curl -sL -o ascii-player.zip https://github.com/emmalhefter-lgtm/towels/archive/refs/heads/claude/peaceful-cerf-x3g5h4.zip && unzip -qo ascii-player.zip && cp -R towels-claude-peaceful-cerf-x3g5h4/ascii-player ~/ && cd ~/ascii-player && bash play.command
```

That puts an `ascii-player` folder in your home folder and starts it. The first
run spends a minute or two setting up OpenCV and numpy. It keeps them inside the
folder, so nothing else on the Mac changes. Then, when it asks for a video:

- **press Enter** to watch the flower demo, or
- **drag a video file from Finder onto the Terminal window**, let go (its location
  appears), and press Enter.

From then on, open the `ascii-player` folder in your home folder (Finder → Go →
Home) and double-click **`play.command`**.

- If Terminal shows `quote>` and won't run anything, press **Ctrl + C**.
- If a box pops up asking to install the **command line developer tools**, click
  **Install**, wait for it, then paste the line again. That's Apple's Python.
- If double-clicking `play.command` ever doesn't work, run it from Terminal
  instead: `bash ~/ascii-player/play.command`
- To try your webcam, type `0` instead of dragging a video in. macOS will ask to
  let Terminal use the camera.

### Windows

Double-click `play.bat`, then drag a video into the window and press Enter. You
can also drop a video straight onto `play.bat`. The first run installs OpenCV and
numpy for you. If Python isn't installed, the window tells you where to get it.

### By hand (any computer)

```
pip install -r requirements.txt
python3 ascii_player.py flowers.mp4
```

Anything OpenCV can open works: mp4, mov, mkv, webm, avi, gif, a photo, a stream
URL, or `0` for the webcam. It plays the picture only, with no sound.

## Make it look like the video

- **Shrink the font** (Cmd + minus on a Mac, Ctrl + minus on Windows) before you
  start. Smaller characters means more of them, so more detail. The player refits
  itself when you resize the window.
- A **tall, narrow window** with a portrait (phone) video gives the TikTok layout.
- **Colours on a Mac:** the built-in Terminal app on macOS before Tahoe (26) can't
  show full 24-bit colour. The player spots that and switches to 256 colours, which
  still looks good, just a little more banded. For the exact look, use
  [iTerm2](https://iterm2.com) (free), or update to macOS Tahoe. If the colours
  ever look scrambled or flat, press **`t`** to switch between 24-bit and 256.
- On Windows, use Windows Terminal (the default on Windows 11). The old blue
  PowerShell window works, but it's slow.

## Keys

| Key | Does |
| --- | --- |
| `space` | pause / play |
| `←` `→` | back / forward 5 seconds |
| `m` | switch between ASCII and **blocks** (`▀`, two solid colour pixels per character, the sharpest picture) |
| `c` | colour on / off |
| `e` | edge lines: off → low → medium → high |
| `r` | next character set: classic, simple, dense, shade, binary |
| `+` `-` | more / less saturation |
| `[` `]` | darker / brighter |
| `{` `}` | less / more contrast |
| `s` | status bar on / off |
| `l` | loop on / off |
| `t` | 24-bit colour ↔ 256 colours (press it if the colours look wrong) |
| `q` or `Esc` | quit |

## Options

```
python ascii_player.py VIDEO [options]

  -m, --mode ascii|blocks   start in blocks mode
  -w, --width N             use N columns instead of the whole window
  -r, --ramp NAME           classic, simple, dense, shade, binary
  -e, --edges 0..1          how readily outlines turn into - \ | /   (0.5)
      --mono                no colour
      --colors auto|truecolor|256
                            colour depth (auto picks 256 in the old Mac Terminal)
      --saturation X        1.25
      --brightness X        -1 to 1
      --contrast X          1.0
      --gamma X             above 1 brightens shadows
      --bg-tint 0..1        colour glow behind each character         (0.18)
      --quant N             colour step; raise to 8 or 16 if it stutters
      --aspect X            character height / width of your font     (2.0)
      --start SECONDS       start part way in
      --no-loop             stop at the end
      --no-status           hide the status bar
```

## How it works

1. OpenCV decodes a frame and shrinks it to one pixel per character, keeping the
   video's shape (a character is about twice as tall as it is wide).
2. Brightness, contrast and gamma go through a lookup table, then saturation is
   boosted in HSV.
3. Each cell's brightness picks a character from a dark-to-light ramp. Where a
   Sobel filter finds a strong edge, the character becomes `-`, `\`, `|` or `/`,
   whichever matches the edge's direction.
4. The character gets the pixel's colour pushed toward full brightness, and its
   background gets the same colour, dimmed. That background is the faint glow.
5. `draw()` compares the new frame with the last one and only rewrites cells that
   changed. Nearby changes are merged into short runs so the cursor jumps less.
   That's what keeps the terminal at full frame rate.
6. If the terminal still falls behind, frames are skipped rather than slowing
   the video down, so playback stays in real time.
