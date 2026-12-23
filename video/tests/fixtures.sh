#!/bin/sh
# Makes the clips for tests/run.mjs with ffmpeg. Usage: sh tests/fixtures.sh [dir]
# red.mp4 and blue.mp4 are plain colours with a counter of white bars, so a test can tell both the
# clip and the moment from a few pixels. red has a 440 Hz tone, blue has 880 Hz.
# The colour space is written into the files: without it browsers guess, and preview and export may differ.
set -e
D=${1:-/tmp/video-fx}; mkdir -p "$D"
clip() { # name colour frequency seconds size
  ffmpeg -y -loglevel error -f lavfi -i "color=$2:s=$5:r=30:d=$4" -f lavfi -i "sine=$3:d=$4:r=48000" \
    -vf "drawbox=x='iw*t/$4':y=ih*0.9:w=iw*0.02:h=ih*0.1:color=white:t=fill,format=rgb24,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" \
    -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
    -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -ac 2 -shortest "$D/$1.mp4"
}
clip red 0xc01818 440 6 640x360 &
clip blue 0x1830c0 880 6 640x360 &
clip short 0xa020a0 550 1 640x360 &
clip tall 0x18a040 660 4 360x640 &
ffmpeg -y -loglevel error -f lavfi -i "color=0xe0a010:s=800x600" -frames:v 1 "$D/yellow.png" &
ffmpeg -y -loglevel error -f lavfi -i "color=0x10b0b0:s=600x800" -frames:v 1 "$D/teal.png" &
wait
printf '1\n00:00:00,500 --> 00:00:01,500\nFirst line\n\n2\n00:00:02,000 --> 00:00:03,000\nSecond line\n' > "$D/lines.srt"
