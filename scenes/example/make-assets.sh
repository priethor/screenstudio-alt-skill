#!/bin/sh
# Placeholder layers for the example script: two UI-like cards and a row, as plain PNGs.
cd "$(dirname "$0")" && mkdir -p assets
ffmpeg -loglevel error -y -f lavfi -i "color=c=white:s=1200x700" -vf "drawbox=x=60:y=60:w=700:h=70:c=0x111111:t=fill,drawbox=x=60:y=180:w=1000:h=24:c=0xcccccc:t=fill,drawbox=x=60:y=230:w=900:h=24:c=0xcccccc:t=fill,drawbox=x=60:y=280:w=950:h=24:c=0xcccccc:t=fill" -frames:v 1 assets/card-a.png
ffmpeg -loglevel error -y -f lavfi -i "color=c=white:s=1200x700" -vf "drawbox=x=60:y=60:w=700:h=70:c=0x111111:t=fill,drawbox=x=60:y=180:w=1000:h=24:c=0xcccccc:t=fill,drawbox=x=60:y=400:w=500:h=120:c=0x5b8cff:t=fill" -frames:v 1 assets/card-b.png
for n in 1 2 3; do ffmpeg -loglevel error -y -f lavfi -i "color=c=white:s=1120x82" -vf "drawbox=x=40:y=28:w=$((300 + n * 90)):h=26:c=0x555555:t=fill" -frames:v 1 assets/row-$n.png; done
ffmpeg -loglevel error -y -f lavfi -i "color=c=0x5b8cff:s=320x320,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(hypot(X-160,Y-160),150),255,0)'" -frames:v 1 assets/logo.png
