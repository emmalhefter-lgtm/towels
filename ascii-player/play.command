#!/bin/bash
# ASCII Player for Mac. Double-click this file in Finder (or run: bash play.command [video]).
# The first run sets up OpenCV and numpy in a private .venv folder next to this file.

cd "$(dirname "$0")" || exit 1

close_prompt() {
  echo
  read -r -p "  Press Enter to close. " _
}

# ---- Python ----------------------------------------------------------------
if ! python3 -c 'import sys; sys.exit(sys.version_info < (3, 8))' >/dev/null 2>&1; then
  echo
  echo "  Python 3 isn't set up on this Mac yet."
  echo
  echo "  If a box popped up offering to install the \"command line developer tools\","
  echo "  click Install, wait for it to finish, then run this again."
  echo
  echo "  No box? Get Python from https://www.python.org/downloads/ , install it,"
  echo "  then run this again."
  close_prompt
  exit 1
fi

# ---- first run: OpenCV + numpy in .venv ------------------------------------
if ! .venv/bin/python -c 'import cv2, numpy' >/dev/null 2>&1; then
  echo
  echo "  First run: setting up OpenCV and numpy. This takes a minute or two..."
  echo
  rm -rf .venv
  if ! python3 -m venv .venv \
     || ! .venv/bin/python -m pip install --quiet --upgrade pip \
     || ! .venv/bin/python -m pip install --quiet -r requirements.txt; then
    rm -rf .venv
    echo
    echo "  Setup failed. Check the internet connection and run this again."
    close_prompt
    exit 1
  fi
  echo "  Done."
fi

# ---- which video? ----------------------------------------------------------
play() {
  .venv/bin/python ascii_player.py "$@"
}

if [ -n "$1" ]; then          # bash play.command clip.mov [options]
  play "$@" || close_prompt
  exit
fi

while true; do
  # Forget anything typed while setup ran (an extra Enter after pasting would
  # otherwise answer the question below before it is even asked).
  [ -t 0 ] && .venv/bin/python -c 'import sys, termios; termios.tcflush(0, termios.TCIFLUSH)' 2>/dev/null
  echo
  echo "  Press Enter to watch the flower demo."
  echo
  echo "  Or play your own video: find it in Finder, drag it onto this window,"
  echo "  let go, then press Enter.  (Type 0 for the webcam.  Ctrl+C to quit.)"
  echo
  VIDEO=""
  # no -r on purpose: it turns Finder's "My\ Video.mov" back into "My Video.mov"
  read -p "  Video: " VIDEO || { echo; exit 0; }
  VIDEO="${VIDEO%\"}"; VIDEO="${VIDEO#\"}"    # strip quotes some terminals add
  VIDEO="${VIDEO%\'}"; VIDEO="${VIDEO#\'}"
  VIDEO="${VIDEO/#\~/$HOME}"                  # ~/Movies/clip.mov
  [ -z "$VIDEO" ] && VIDEO="demo/flowers.mp4"

  if [ "$VIDEO" != "0" ] && [[ "$VIDEO" != *://* ]] && [ ! -f "$VIDEO" ]; then
    echo
    echo "  There's no file called \"$VIDEO\"."
    echo "  Drag the video itself onto this window rather than typing its name."
    continue
  fi
  case "$VIDEO" in
    *.command|*.bat|*.py|*.txt|*.md|*.zip)
      echo
      echo "  \"$(basename "$VIDEO")\" isn't a video. Try an .mp4, .mov, .m4v, .gif ..."
      continue ;;
  esac

  if play "$VIDEO"; then
    exit 0
  fi
  echo
  echo "  That file didn't play. Try a different video (.mp4, .mov, .m4v, .gif ...)."
done
