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
VIDEO="$1"
if [ -z "$VIDEO" ]; then
  echo
  echo "  Drag a video file into this window and press Enter."
  echo "  (Or type 0 and press Enter to use the webcam.)"
  echo
  # no -r on purpose: it turns Finder's "My\ Video.mov" back into "My Video.mov"
  read -p "  Video: " VIDEO
fi
VIDEO="${VIDEO%\"}"; VIDEO="${VIDEO#\"}"      # strip quotes some terminals add
VIDEO="${VIDEO%\'}"; VIDEO="${VIDEO#\'}"
VIDEO="${VIDEO/#\~/$HOME}"                    # ~/Movies/clip.mov
[ -z "$VIDEO" ] && exit 0

shift
.venv/bin/python ascii_player.py "$VIDEO" "$@" || close_prompt
