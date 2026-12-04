#!/usr/bin/env python3
"""
ascii_player.py - play any video as colour ASCII art in your terminal.

    python ascii_player.py flowers.mp4
    python ascii_player.py 0                          (your webcam)
    python ascii_player.py                            (the flower demo)

Keys while it plays
    space        pause / play
    left right   back / forward 5 seconds
    m            ascii  <->  blocks (two coloured pixels per character)
    c            colour on / off
    e            edge lines (- \\ | /): off, low, medium, high
    r            next character set
    + -          more / less saturation
    [ ]  { }     darker / brighter,  less / more contrast
    s            status bar on / off
    l            loop on / off
    t            24-bit colour <-> 256 colours (if the colours look wrong)
    q  esc       quit

Needs Python 3.8+ with opencv-python and numpy (play.command / play.bat install them).
Plays mp4, mov, mkv, webm, avi, gif, photos, stream URLs and webcams. Picture only.
"""

from __future__ import annotations

import argparse
import functools
import os
import shutil
import sys
import time
from dataclasses import dataclass

try:
    import cv2
    import numpy as np
except ImportError:  # pragma: no cover - friendly message instead of a traceback
    sys.exit("ascii_player needs OpenCV and numpy. Install them with:\n\n"
             "    pip install opencv-python numpy\n")


# Dark -> light. The first character must be a space: it is used for black.
RAMPS = {
    "classic": " .'`^\",:;Il!i><~+_-?][}{1)(|\\/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
    "simple": " .:-=+*#%@",
    "dense": " .:;irsXA253hMHGS#9B&@",
    "shade": " ░▒▓█",
    "binary": " 01",
}
EDGE_STEPS = (0.0, 0.3, 0.5, 0.8)
SYNC_ON, SYNC_OFF = "\x1b[?2026h", "\x1b[?2026l"  # ask the terminal to paint whole frames


@dataclass
class Settings:
    mode: str = "ascii"        # "ascii", or "blocks" = ▀ half blocks, two pixels per cell
    color: bool = True         # False = plain characters in the terminal's own colour
    colors: str = "truecolor"  # or "256" for terminals without 24-bit colour
    ramp: str = "classic"      # key into RAMPS
    width: int = 0             # columns to use; 0 = as big as the terminal allows
    saturation: float = 1.25   # 1.0 = untouched
    brightness: float = 0.0    # -1 .. 1
    contrast: float = 1.0      # 1.0 = untouched
    gamma: float = 1.0         # > 1 lifts the shadows
    edges: float = 0.5        # 0 = off .. 1 = edge lines almost everywhere
    bg_tint: float = 0.18      # how much colour bleeds into each cell's background
    quant: int = 4             # colour step; bigger = fewer escape codes, faster
    cell_aspect: float = 2.0   # character height / width of your terminal font
    status: bool = True        # status bar on the bottom line
    loop: bool = True          # start again at the end


class Terminal:
    """Alternate screen, hidden cursor, non-blocking keys, buffered writes. Windows + Unix."""

    def __init__(self) -> None:
        self.out = sys.stdout.buffer
        self.windows = os.name == "nt"
        self._saved = None

    def __enter__(self) -> "Terminal":
        if self.windows:
            self._enable_windows_vt()
        elif sys.stdin.isatty():
            import termios
            import tty
            self._saved = termios.tcgetattr(sys.stdin.fileno())
            tty.setcbreak(sys.stdin.fileno())
        # alternate screen, hide cursor, no line wrap, clear
        self.write("\x1b[?1049h\x1b[?25l\x1b[?7l\x1b[0m\x1b[2J")
        self.flush()
        return self

    def __exit__(self, *exc) -> None:
        self.write(SYNC_OFF + "\x1b[0m\x1b[2J\x1b[?7h\x1b[?25h\x1b[?1049l")
        self.flush()
        if self._saved is not None:
            import termios
            termios.tcsetattr(sys.stdin.fileno(), termios.TCSADRAIN, self._saved)

    @staticmethod
    def _enable_windows_vt() -> None:
        import ctypes
        k32 = ctypes.windll.kernel32
        handle = k32.GetStdHandle(-11)  # STD_OUTPUT_HANDLE
        mode = ctypes.c_uint32()
        if k32.GetConsoleMode(handle, ctypes.byref(mode)):
            # ENABLE_PROCESSED_OUTPUT | ENABLE_VIRTUAL_TERMINAL_PROCESSING
            k32.SetConsoleMode(handle, mode.value | 0x0001 | 0x0004)
        k32.SetConsoleOutputCP(65001)  # UTF-8, for ▀ ░ ▒ ▓ █

    def size(self) -> tuple[int, int]:
        size = shutil.get_terminal_size((80, 24))
        return max(size.columns, 1), max(size.lines, 1)

    def write(self, text: str) -> None:
        self.out.write(text.encode("utf-8"))

    def flush(self) -> None:
        self.out.flush()

    def key(self) -> str | None:
        """The next key press, or None. Arrow keys come back as "left" / "right" / "up" / "down"."""
        if self.windows:
            import msvcrt
            if not msvcrt.kbhit():
                return None
            ch = msvcrt.getwch()
            if ch in ("\x00", "\xe0"):
                return {"K": "left", "M": "right", "H": "up", "P": "down"}.get(msvcrt.getwch())
            return ch
        import select
        fd = sys.stdin.fileno()
        if not sys.stdin.isatty() or not select.select([fd], [], [], 0)[0]:
            return None
        data = os.read(fd, 1).decode("latin-1")
        if data == "\x1b" and select.select([fd], [], [], 0.01)[0]:
            seq = os.read(fd, 8).decode("latin-1")
            return {"[D": "left", "[C": "right", "[A": "up", "[B": "down",
                    "OD": "left", "OC": "right", "OA": "up", "OB": "down"}.get(seq[:2])
        return data or None


class Source:
    """A video file, image, stream URL or webcam number, decoded by OpenCV."""

    def __init__(self, path: str) -> None:
        self.live = path.isdigit()
        self.cap = cv2.VideoCapture(int(path) if self.live else path)
        if not self.cap.isOpened():
            raise SystemExit(f"Can't play {path!r}: " + ("OpenCV can't read it as a video." if os.path.exists(path) else "there's no such file."))
        fps = self.cap.get(cv2.CAP_PROP_FPS)
        self.fps = fps if 1.0 <= fps <= 240.0 else 30.0
        self.frames = max(int(self.cap.get(cv2.CAP_PROP_FRAME_COUNT)), 0)
        self.w = int(self.cap.get(cv2.CAP_PROP_FRAME_WIDTH)) or 640
        self.h = int(self.cap.get(cv2.CAP_PROP_FRAME_HEIGHT)) or 480
        self.pos = 0  # index of the next frame read() returns

    @property
    def duration(self) -> float:
        return self.frames / self.fps

    def read(self) -> np.ndarray | None:
        ok, frame = self.cap.read()
        if not ok:
            return None
        self.pos += 1
        return frame

    def skip(self, n: int) -> None:
        """Drop n frames without decoding them into images (used to catch up)."""
        for _ in range(n):
            if not self.cap.grab():
                return
            self.pos += 1

    def seek(self, frame_no: int) -> None:
        if self.live:
            return
        frame_no = max(0, min(frame_no, self.frames - 1)) if self.frames else 0
        self.cap.set(cv2.CAP_PROP_POS_FRAMES, frame_no)
        self.pos = frame_no

    def close(self) -> None:
        self.cap.release()


class Renderer:
    """Turns BGR frames into (glyph, fg, bg) grids and paints only what changed."""

    def __init__(self, settings: Settings, term: Terminal, src_w: int, src_h: int) -> None:
        self.s = settings
        self.term = term
        self.src_w, self.src_h = src_w, src_h
        self.term_size = (0, 0)
        self.cols = self.rows = self.x0 = self.y0 = 0
        self.prev = None
        self.cur_fg = self.cur_bg = None
        self.retune()
        self.layout()

    def layout(self) -> None:
        """Fit the picture to the terminal, keep its shape, centre it. Repaints everything."""
        s = self.s
        tw, th = self.term.size()
        self.term_size = (tw, th)
        avail_w = max(tw - 1, 1)                    # never touch the last column
        avail_h = max(th - (1 if s.status else 0), 1)
        ratio = self.src_h / self.src_w / s.cell_aspect
        cols = min(s.width or avail_w, avail_w)
        rows = round(cols * ratio)
        if rows > avail_h:
            rows = avail_h
            cols = min(round(rows / ratio), avail_w)
        self.cols, self.rows = max(cols, 1), max(rows, 1)
        self.x0 = (avail_w - self.cols) // 2
        self.y0 = (avail_h - self.rows) // 2
        self.reset()

    def retune(self) -> None:
        """Rebuild the character ramp and the brightness / contrast / gamma table."""
        s = self.s
        self.ramp = np.array(list(RAMPS[s.ramp]), dtype="<U1")
        x = np.arange(256, dtype=np.float32) / 255.0
        x = np.clip((x - 0.5) * s.contrast + 0.5 + s.brightness, 0.0, 1.0)
        x = x ** (1.0 / max(s.gamma, 0.05))
        self.lut = np.clip(x * 255.0 + 0.5, 0, 255).astype(np.uint8)

    def reset(self) -> None:
        """Forget what is on screen, so the next draw() paints every cell."""
        self.prev = None
        self.cur_fg = self.cur_bg = None
        self.term.write("\x1b[0m\x1b[2J")

    def _pack(self, rgb: np.ndarray) -> np.ndarray:
        """(h, w, 3) float RGB -> (h, w) int32 0xRRGGBB, or 1 << 24 | xterm-256 index."""
        c = np.clip(rgb, 0, 255).astype(np.int32)
        if self.s.colors == "256":
            return xterm256(c) | 1 << 24
        q = max(int(self.s.quant), 1)
        if q > 1:
            c = c // q * q
        return (c[..., 0] << 16) | (c[..., 1] << 8) | c[..., 2]

    @staticmethod
    @functools.lru_cache(maxsize=1 << 16)
    def _sgr(kind: str, value: int) -> str:
        """Escape code for foreground "f" / background "b" colour; -1 = terminal default."""
        if value < 0:
            return "\x1b[39m" if kind == "f" else "\x1b[49m"
        if value >> 24:  # a 256-colour palette index, see _pack
            return f"\x1b[{38 if kind == 'f' else 48};5;{value & 255}m"
        r, g, b = value >> 16 & 255, value >> 8 & 255, value & 255
        return f"\x1b[{38 if kind == 'f' else 48};2;{r};{g};{b}m"

    def convert(self, frame: np.ndarray):
        s, cols, rows = self.s, self.cols, self.rows
        use_blocks = s.mode == "blocks" and s.color
        img = cv2.resize(frame, (cols, rows * 2 if use_blocks else rows), interpolation=cv2.INTER_AREA)
        img = cv2.LUT(img, self.lut)
        if s.saturation != 1.0 and s.color:
            hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV).astype(np.float32)
            hsv[..., 1] = np.clip(hsv[..., 1] * s.saturation, 0, 255)
            img = cv2.cvtColor(hsv.astype(np.uint8), cv2.COLOR_HSV2BGR)
        rgb = img[..., ::-1].astype(np.float32)

        if use_blocks:
            glyph = np.full((rows, cols), "▀", dtype="<U1")
            return glyph, self._pack(rgb[0::2]), self._pack(rgb[1::2])

        lum = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]) / 255.0
        n = len(self.ramp)
        idx = np.clip((lum * (n - 1) + 0.5).astype(np.int32), 0, n - 1)
        idx[lum < 0.06] = 0
        glyph = self.ramp[idx]

        if s.edges > 0:
            gray = lum.astype(np.float32)
            gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
            gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
            mag = np.hypot(gx, gy) / 4.0
            ang = (np.degrees(np.arctan2(gy, gx)) + 90.0) % 180.0
            sel = np.array(["-", "\\", "|", "/"])[(((ang + 22.5) % 180.0) // 45).astype(np.int32)]
            mask = (mag > (0.8 - 0.6 * s.edges)) & (lum > 0.12)
            glyph = np.where(mask, sel, glyph)

        if not s.color:
            neg = np.full(glyph.shape, -1, dtype=np.int32)
            return glyph, neg, neg

        v = np.maximum(rgb.max(-1, keepdims=True), 1.0)
        fg_rgb = rgb * 0.4 + rgb * (255.0 / v) * 0.6
        fg = self._pack(fg_rgb)
        bg = self._pack(rgb * s.bg_tint)
        blank = glyph == " "
        fg = np.where(blank, 0, fg)
        return glyph, fg, bg


    def draw(self, grid) -> int:
        glyph, fg, bg = grid
        out: list[str] = []
        pg = self.prev
        for y in range(self.rows):
            if pg is None:
                idxs = np.arange(self.cols)
            else:
                ch = (glyph[y] != pg[0][y]) | (fg[y] != pg[1][y]) | (bg[y] != pg[2][y])
                idxs = np.flatnonzero(ch)
                if idxs.size == 0:
                    continue

            seg_start = prev_i = int(idxs[0])
            segs = []
            for i in idxs[1:]:
                i = int(i)
                if i - prev_i > 6:
                    segs.append((seg_start, prev_i)); seg_start = i
                prev_i = i
            segs.append((seg_start, prev_i))
            for a, b in segs:
                out.append(f"\x1b[{self.y0 + y + 1};{self.x0 + a + 1}H")
                for x in range(a, b + 1):
                    f, k = int(fg[y, x]), int(bg[y, x])
                    if k != self.cur_bg:
                        out.append(self._sgr("b", k)); self.cur_bg = k
                    if f != self.cur_fg:
                        out.append(self._sgr("f", f)); self.cur_fg = f
                    out.append(glyph[y, x])
        self.prev = (glyph.copy(), fg.copy(), bg.copy())
        text = "".join(out)
        if text:
            self.term.write(text)
        return len(text)

    def status_bar(self, text: str) -> None:
        """Paint `text` on the bottom line, in grey, without disturbing the picture."""
        tw, th = self.term_size
        line = text[: tw - 1].ljust(tw - 1)
        self.term.write(f"\x1b[{th};1H\x1b[0m\x1b[48;2;24;24;28m\x1b[38;2;150;150;160m{line}\x1b[0m")
        self.cur_fg = self.cur_bg = None


# 256-colour fallback. The macOS Terminal app before macOS 26 (Tahoe) can't show 24-bit
# colour and scrambles it, so there each colour is snapped to the nearest xterm-256 entry.
_CUBE = np.array([0, 95, 135, 175, 215, 255], dtype=np.int32)
_CUBE_STEP = np.searchsorted([47, 115, 155, 195, 235], np.arange(256), side="left")


def xterm256(c: np.ndarray) -> np.ndarray:
    """int RGB (..., 3) -> nearest xterm-256 index: the 6x6x6 cube (16-231) or greys (232-255)."""
    step = _CUBE_STEP[c]
    d_cube = ((c - _CUBE[step]) ** 2).sum(-1)
    grey_i = np.clip((c.sum(-1) // 3 - 3) // 10, 0, 23)    # greys are 8, 18, ... 238
    d_grey = ((c - (8 + 10 * grey_i)[..., None]) ** 2).sum(-1)
    cube_i = 16 + 36 * step[..., 0] + 6 * step[..., 1] + step[..., 2]
    return np.where(d_grey < d_cube, 232 + grey_i, cube_i).astype(np.int32)


def detect_colors() -> str:
    """"truecolor" for terminals that show 24-bit colour, "256" for those that don't."""
    if os.environ.get("COLORTERM", "").lower() in ("truecolor", "24bit"):
        return "truecolor"
    if os.environ.get("TERM_PROGRAM") == "Apple_Terminal":
        import platform
        major = int((platform.mac_ver()[0] or "0").split(".")[0] or 0)
        return "truecolor" if major >= 16 else "256"  # Tahoe reports 26, or 16 to older builds
    return "truecolor"


def clock(seconds: float) -> str:
    seconds = max(int(seconds), 0)
    h, rest = divmod(seconds, 3600)
    return f"{h}:{rest // 60:02d}:{rest % 60:02d}" if h else f"{rest // 60}:{rest % 60:02d}"


class Player:
    """Keeps the picture in time with the video, drops frames if the terminal is slow."""

    def __init__(self, src: Source, settings: Settings, term: Terminal) -> None:
        self.src, self.s, self.term = src, settings, term
        self.r = Renderer(settings, term, src.w, src.h)
        self.frame: np.ndarray | None = None
        self.paused = False
        self.dirty = True
        self.shown_fps = 0.0
        self._drawn = 0
        self._fps_t = time.perf_counter()
        self._status_text = None
        self._anchor()

    def _anchor(self) -> None:
        """From now on, frame number src.pos is due at this moment."""
        self.anchor_t = time.perf_counter()
        self.anchor_f = self.src.pos

    def run(self) -> None:
        src, r = self.src, self.r
        while True:
            if not self.handle_keys():
                return
            if self.term.size() != r.term_size:
                r.layout()
                self._status_text = None
                self.dirty = True

            if not self.paused or self.frame is None:
                now = time.perf_counter()
                due = self.anchor_f + int((now - self.anchor_t) * src.fps)
                if src.live or self.frame is None or src.pos <= due:
                    if not src.live and due - src.pos > 0:
                        src.skip(due - src.pos)  # we are late: drop frames, don't fall behind
                    frame = src.read()
                    if frame is None:
                        if not self.s.loop or src.live or self.frame is None:
                            return
                        src.seek(0)
                        self._anchor()
                        continue
                    self.frame = frame
                    self.dirty = True

            if self.dirty and self.frame is not None:
                self.term.write(SYNC_ON)
                r.draw(r.convert(self.frame))
                self._draw_status()
                self.term.write(SYNC_OFF)
                self.term.flush()
                self.dirty = False
                self._count_fps()

            if self.paused:
                time.sleep(0.02)
            elif not src.live:
                next_due = self.anchor_t + (src.pos - self.anchor_f) / src.fps
                time.sleep(min(max(next_due - time.perf_counter(), 0.0), 0.02))

    def _count_fps(self) -> None:
        self._drawn += 1
        now = time.perf_counter()
        if now - self._fps_t >= 1.0:
            self.shown_fps = self._drawn / (now - self._fps_t)
            self._drawn, self._fps_t = 0, now

    def _draw_status(self) -> None:
        if not self.s.status:
            return
        s, src = self.s, self.src
        where = "live" if src.live else f"{clock(src.pos / src.fps)} / {clock(src.duration)}"
        text = (f" {'❚❚' if self.paused else '▶'} {where}  │  {s.mode}"
                f"{'' if s.mode == 'blocks' and s.color else ' · ' + s.ramp}  │  "
                f"{('colour' if s.colors == 'truecolor' else '256 colours') if s.color else 'mono'}  │  edges {s.edges:.1f}  │  sat {s.saturation:.2f}  │  "
                f"{self.shown_fps:4.1f} fps  │  {self.r.cols}×{self.r.rows}  │  "
                f"space ←→ m c e r +- [] {{}} s l t q")
        if text != self._status_text:
            self.r.status_bar(text)
            self._status_text = text

    def seek(self, seconds: float) -> None:
        if self.src.live:
            return
        self.src.seek(self.src.pos - 1 + int(seconds * self.src.fps))
        frame = self.src.read()
        if frame is not None:
            self.frame = frame
        self._anchor()
        self.dirty = True

    def handle_keys(self) -> bool:
        """Apply every waiting key press. Returns False when it is time to quit."""
        s, r = self.s, self.r
        while (k := self.term.key()) is not None:
            if k in ("q", "Q", "\x1b", "\x03"):
                return False
            elif k == " ":
                self.paused = not self.paused
                self._anchor()
            elif k == "left":
                self.seek(-5)
            elif k == "right":
                self.seek(+5)
            elif k == "m":
                s.mode = "blocks" if s.mode == "ascii" else "ascii"
            elif k == "c":
                s.color = not s.color
            elif k == "e":
                s.edges = EDGE_STEPS[(EDGE_STEPS.index(s.edges) + 1) % len(EDGE_STEPS)] \
                    if s.edges in EDGE_STEPS else 0.0
            elif k == "r":
                names = list(RAMPS)
                s.ramp = names[(names.index(s.ramp) + 1) % len(names)]
                r.retune()
            elif k in ("+", "="):
                s.saturation = min(round(s.saturation + 0.1, 2), 3.0)
            elif k in ("-", "_"):
                s.saturation = max(round(s.saturation - 0.1, 2), 0.0)
            elif k in ("[", "]"):
                s.brightness = min(max(s.brightness + (0.05 if k == "]" else -0.05), -1.0), 1.0)
                r.retune()
            elif k in ("{", "}"):
                s.contrast = min(max(s.contrast + (0.1 if k == "}" else -0.1), 0.1), 4.0)
                r.retune()
            elif k == "s":
                s.status = not s.status
                r.layout()
            elif k == "l":
                s.loop = not s.loop
            elif k == "t":
                s.colors = "256" if s.colors == "truecolor" else "truecolor"
            else:
                continue
            self._status_text = None
            self.dirty = True
        return True


DEMO = os.path.join(os.path.dirname(os.path.abspath(__file__)), "demo", "flowers.mp4")


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    d = Settings()
    p = argparse.ArgumentParser(
        prog="ascii_player.py",
        description="Play a video as colour ASCII art in the terminal.",
        epilog="Keys: space pause, ←/→ seek, m mode, c colour, e edges, r characters, "
               "+/- saturation, [/] brightness, {/} contrast, s status bar, l loop, "
               "t 24-bit/256 colours, q quit.")
    p.add_argument("source", nargs="?", default=DEMO,
                   help="video file, image, stream URL, or a webcam number such as 0 "
                        "(default: the flower demo)")
    p.add_argument("-m", "--mode", choices=("ascii", "blocks"), default=d.mode,
                   help="ascii characters, or ▀ blocks with two pixels per cell (default: ascii)")
    p.add_argument("-w", "--width", type=int, default=d.width,
                   help="columns to use (default: fill the terminal)")
    p.add_argument("-r", "--ramp", choices=tuple(RAMPS), default=d.ramp,
                   help="character set, dark to light (default: classic)")
    p.add_argument("--mono", action="store_true", help="no colour, just characters")
    p.add_argument("--colors", choices=("auto", "truecolor", "256"), default="auto",
                   help="colour depth; auto picks 256 in the old macOS Terminal (default: auto)")
    p.add_argument("-e", "--edges", type=float, default=d.edges,
                   help="0 to 1: how readily outlines become - \\ | / (default: 0.5)")
    p.add_argument("--saturation", type=float, default=d.saturation, help="default: 1.25")
    p.add_argument("--brightness", type=float, default=d.brightness, help="-1 to 1 (default: 0)")
    p.add_argument("--contrast", type=float, default=d.contrast, help="default: 1.0")
    p.add_argument("--gamma", type=float, default=d.gamma, help="above 1 lifts shadows (default: 1.0)")
    p.add_argument("--bg-tint", type=float, default=d.bg_tint,
                   help="0 to 1: colour behind each character (default: 0.18)")
    p.add_argument("--quant", type=int, default=d.quant,
                   help="colour step 1-32; raise it if playback stutters (default: 4)")
    p.add_argument("--aspect", type=float, default=d.cell_aspect,
                   help="character height / width of your font (default: 2.0)")
    p.add_argument("--start", type=float, default=0.0, help="start this many seconds in")
    p.add_argument("--no-loop", action="store_true", help="stop at the end instead of looping")
    p.add_argument("--no-status", action="store_true", help="hide the status bar")
    return p.parse_args(argv)


def main(argv: list[str] | None = None) -> None:
    a = parse_args(argv)
    settings = Settings(
        mode=a.mode, color=not a.mono, ramp=a.ramp, width=max(a.width, 0),
        colors=detect_colors() if a.colors == "auto" else a.colors,
        saturation=a.saturation, brightness=a.brightness, contrast=a.contrast, gamma=a.gamma,
        edges=min(max(a.edges, 0.0), 1.0), bg_tint=min(max(a.bg_tint, 0.0), 1.0),
        quant=min(max(a.quant, 1), 64), cell_aspect=a.aspect if a.aspect > 0 else 2.0,
        status=not a.no_status, loop=not a.no_loop,
    )
    src = Source(a.source)
    if a.start > 0:
        src.seek(int(a.start * src.fps))
    try:
        with Terminal() as term:
            Player(src, settings, term).run()
    except KeyboardInterrupt:
        pass
    finally:
        src.close()


if __name__ == "__main__":
    main()
