#!/bin/sh
# Makes the clips for tests/run.mjs with ffmpeg. Usage: sh tests/fixtures.sh [dir]
# red.mp4 and blue.mp4 are plain colours with a counter of white bars, so a test can tell both the
# clip and the moment from a few pixels. red has a 440 Hz tone, blue has 880 Hz.
# The colour space is written into the files: without it browsers guess, and preview and export may differ.
set -e
D=${1:-/tmp/video-fx}; mkdir -p "$D"
clip() { # name colour frequency seconds size
  # The bar is laid over the picture: drawbox reads t as its thickness, not as the time, in some versions of ffmpeg
  ffmpeg -y -loglevel error -f lavfi -i "color=$2:s=$5:r=30:d=$4" -f lavfi -i "sine=$3:d=$4:r=48000" -f lavfi -i "color=white:s=$((${5%x*} / 50))x$((${5#*x} / 10)):r=30:d=$4" \
    -filter_complex "[0][2]overlay=x='W*t/$4':y=H*0.9:format=rgb,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]" -map "[v]" -map 1:a \
    -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
    -c:v libx264 -preset veryfast -pix_fmt yuv420p -c:a aac -ac 2 -shortest "$D/$1.mp4"
}
clip red 0xc01818 440 6 640x360 &
clip blue 0x1830c0 880 6 640x360 &
clip short 0xa020a0 550 1 640x360 &
clip tall 0x18a040 660 4 360x640 &
# A red square in front of an unevenly lit green cloth
ffmpeg -y -loglevel error -f lavfi -i "gradients=s=640x360:c0=0x18b050:c1=0x0c7834:x0=0:y0=0:x1=640:y1=360:speed=0.00001:r=30:d=2" -f lavfi -i "color=0xc03020:s=200x200:r=30:d=2" \
  -filter_complex "[0][1]overlay=x=220:y=80:format=rgb,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]" -map "[v]" -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
  -c:v libx264 -preset veryfast -crf 16 "$D/green.mp4" &
# Like an iPhone in portrait: HEVC, 10 bit, turned by a flag in the file. Red on top, blue below
ffmpeg -y -loglevel error -f lavfi -i "color=0x1830c0:s=640x360:r=30:d=1" -f lavfi -i "color=0xc01818:s=320x360:r=30:d=1" -f lavfi -i "sine=440:d=1:r=48000" \
  -filter_complex "[0][1]overlay=x=0:y=0:format=rgb,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p10le[v]" -map "[v]" -map 2:a -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv \
  -c:v libx265 -x265-params log-level=error -preset ultrafast -tag:v hvc1 -c:a aac "$D/flat.mov" && ffmpeg -y -loglevel error -display_rotation -90 -i "$D/flat.mov" -c copy -tag:v hvc1 "$D/iphone.mov" && rm "$D/flat.mov" &
# Speech with hiss
ffmpeg -y -loglevel error -i "$(dirname "$0")/fixtures/jfk.mp3" -f lavfi -i "anoisesrc=r=48000:a=0.03:c=white:d=11:s=7" -filter_complex "[0]aresample=48000,volume=0.9[a];[a][1]amix=normalize=0:duration=first" -ac 1 "$D/noisy.wav" &
ffmpeg -y -loglevel error -f lavfi -i "color=0xe0a010:s=800x600" -frames:v 1 "$D/yellow.png" &
ffmpeg -y -loglevel error -f lavfi -i "color=0x10b0b0:s=600x800" -frames:v 1 "$D/teal.png" &
wait
printf '1\n00:00:00,500 --> 00:00:01,500\nFirst line\n\n2\n00:00:02,000 --> 00:00:03,000\nSecond line\n' > "$D/lines.srt"
