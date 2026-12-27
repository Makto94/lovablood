#!/bin/sh
# Bloodshot's Linux host is written against FFmpeg 8 headers. Older ones differ only in const.
exec "${FILM_CLANG:-clang-19}" -Wno-incompatible-function-pointer-types -Wno-error "$@"
