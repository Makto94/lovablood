#!/usr/bin/env python3
"""Cleans path-traced stills with Intel Open Image Denoise.

usage: denoise.py in.png out.png [in.png out.png ...]
OIDN_LIB is the path of libOpenImageDenoise.so.2. Needs numpy and Pillow.
"""
import ctypes as c
import os
import sys

import numpy as np
from PIL import Image

CPU, FLOAT3 = 1, 3
lib = c.CDLL(os.environ.get("OIDN_LIB", "libOpenImageDenoise.so.2"))
ptr, size = c.c_void_p, c.c_size_t
lib.oidnNewDevice.restype, lib.oidnNewDevice.argtypes = ptr, [c.c_int]
lib.oidnCommitDevice.argtypes = [ptr]
lib.oidnNewFilter.restype, lib.oidnNewFilter.argtypes = ptr, [ptr, c.c_char_p]
lib.oidnSetSharedFilterImage.argtypes = [ptr, c.c_char_p, ptr, c.c_int] + [size] * 5
lib.oidnSetFilterBool.argtypes = [ptr, c.c_char_p, c.c_bool]
lib.oidnCommitFilter.argtypes = [ptr]
lib.oidnExecuteFilter.argtypes = [ptr]
lib.oidnGetDeviceError.argtypes = [ptr, c.POINTER(c.c_char_p)]

device = lib.oidnNewDevice(CPU)
lib.oidnCommitDevice(device)
filters = {}


def denoise(picture):
    """Takes and returns a height x width x 3 sRGB array, 0 to 1."""
    h, w = picture.shape[:2]
    if (h, w) not in filters:
        src, dst = np.empty((h, w, 3), "f4"), np.empty((h, w, 3), "f4")
        f = lib.oidnNewFilter(device, b"RT")
        for name, image in ((b"color", src), (b"output", dst)):
            lib.oidnSetSharedFilterImage(f, name, image.ctypes.data, FLOAT3, w, h, 0, 0, 0)
        lib.oidnSetFilterBool(f, b"srgb", True)
        lib.oidnCommitFilter(f)
        filters[h, w] = src, dst, f
    src, dst, f = filters[h, w]
    src[:] = picture
    lib.oidnExecuteFilter(f)
    message = c.c_char_p()
    if lib.oidnGetDeviceError(device, c.byref(message)):
        raise RuntimeError(message.value.decode())
    return dst


for source, target in zip(sys.argv[1::2], sys.argv[2::2]):
    clean = denoise(np.asarray(Image.open(source).convert("RGB"), "f4") / 255)
    Image.fromarray((clean.clip(0, 1) * 255 + 0.5).astype("u1")).save(target)
