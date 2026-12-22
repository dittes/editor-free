"""Makes the test files: python3 tests/fixtures.py [dir]   (default /tmp/hex-out/in)

Always the same bytes, so a failing test can be repeated.
"""
import os, random, struct, sys, zipfile, zlib

MB = 1024 * 1024


def png(width, height):
    chunk = lambda kind, data: struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))
    rows = b''.join(b'\0' + b''.join(bytes((x * 8 & 255, y * 8 & 255, 128)) for x in range(width)) for y in range(height))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', width, height, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(rows)) + chunk(b'IEND', b'')


def make(folder):
    os.makedirs(folder, exist_ok=True)
    rnd = random.Random(7)
    a = bytearray(rnd.randbytes(200_000))
    for offset, text in ((0x40, b'Hello, Hex Studio!'), (0x800, b'hello again'), (0x900, b'Hello'), (0x1000, b'Hello'), (0x1100, b'Hallo'), (0x20000, b'Hello'), (0x20100, b'HELLO')):
        a[offset:offset + len(text)] = text
    b = bytearray(a)
    for offset in (5, 1000, 1001, 5000, 150_000):
        b[offset] ^= 0xFF
    b += b'longer'
    files = {'a.bin': a, 'b.bin': b, 'img.png': png(32, 24)}
    for name, data in files.items():
        with open(os.path.join(folder, name), 'wb') as f: f.write(data)
    with zipfile.ZipFile(os.path.join(folder, 'arch.zip'), 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('hello.txt', 'Hello from the archive\n' * 20)
        z.writestr('dir/data.bin', bytes(range(256)))
    # 200 MB with a word at 150 MB, for reading, searching and hashing without loading the file
    block = rnd.randbytes(MB)
    with open(os.path.join(folder, 'big.bin'), 'wb') as f:
        for i in range(200): f.write(b'NEEDLE' + block[6:] if i == 150 else block[:-4] + b'END!' if i == 199 else block)


if __name__ == '__main__':
    make(sys.argv[1] if len(sys.argv) > 1 else '/tmp/hex-out/in')
