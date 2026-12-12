#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
mkdir -p build
"${CXX:-c++}" -std=c++17 -O1 -g -fno-omit-frame-pointer -fsanitize=address,undefined -fno-sanitize-recover=all src/dsp/engine.cpp tests/realtime.cpp -o build/realtime-test
for sr in 8000 44100 48000 96000 192000; do
  build/realtime-test "$sr"
done
