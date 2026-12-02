# ASCII Player

Plays any video as moving, full-colour ASCII art right in the terminal, like the
`ascii_player.py` TikTok. Every frame is rebuilt from characters (`.:-=+*#%@$`),
coloured pixel by pixel, with `- \ | /` traced along the edges.

`Renderer.convert()` and `draw()` are the code from the video, line for line,
and they sit on the same line numbers (259–337) in `ascii_player.py`.

## Run it

**Windows:** double-click `play.bat`, then drag a video into the window and press
Enter. You can also drop a video straight onto `play.bat`. The first run installs
OpenCV and numpy for you. If Python isn't installed, the window tells you where
to get it.

**Mac / Linux:**

```
pip install -r requirements.txt
python3 ascii_player.py flowers.mp4
```

Anything OpenCV can open works: mp4, mov, mkv, webm, avi, gif, a photo, a stream
URL, or `0` for the webcam. It plays the picture only, with no sound.

## Make it look like the video

- **Use a terminal that does 24-bit colour.** That's Windows Terminal (the default
  on Windows 11), iTerm2, kitty, WezTerm, Alacritty, GNOME Terminal or the VS Code
  terminal. The old blue PowerShell window works, but it's slow.
- **Shrink the font** (Ctrl + minus, or Cmd + minus) before you start. Smaller
  characters means more of them, so more detail. The player refits itself when
  the window changes size.
- A **tall, narrow window** with a portrait (phone) video gives the TikTok layout.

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
| `q` or `Esc` | quit |

## Options

```
python ascii_player.py VIDEO [options]

  -m, --mode ascii|blocks   start in blocks mode
  -w, --width N             use N columns instead of the whole window
  -r, --ramp NAME           classic, simple, dense, shade, binary
  -e, --edges 0..1          how readily outlines turn into - \ | /   (0.5)
      --mono                no colour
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
