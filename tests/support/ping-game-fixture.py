# Synthetic local game package for the real extractor entrance. Contains no game assets.
import importlib.util
import io
import math
import struct
import sys
import wave
from pathlib import Path
from compression import zstd

sys.dont_write_bytecode = True
root, game, decoder = map(Path, sys.argv[1:])
spec = importlib.util.spec_from_file_location('extractor', root / 'scripts/ping-extract/extract.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
entries = {}
for index, name in enumerate(module.TEXTURES):
    if index % 2:
        # DXT5, opaque red; small mip levels precede the full size level.
        block = b'\xff\0' + bytes(6) + struct.pack('<HHI', 0xf800, 0, 0)
        raw = b'TEX\0' + struct.pack('<HHBBBB', 4, 4, 1, 12, 0, 1) + block * 3
    else:
        raw = b'TEX\0' + struct.pack('<HHBBBB', 4, 4, 1, 20, 0, 0) + bytes([0, 0, 255, 255]) * 16
    entries[f'assets/ux/minimap/pings/{name}.tex'] = raw

buf = io.BytesIO()
with wave.open(buf, 'wb') as wav:
    wav.setnchannels(1); wav.setsampwidth(2); wav.setframerate(8000)
    wav.writeframes(b''.join(struct.pack('<h', int(math.sin(i * 0.6) * 1000)) for i in range(400)))
pcm = buf.getvalue()
objects = []
for index, (name, event) in enumerate(module.SOUNDS.items()):
    sid, aid = 1000 + index, 2000 + index
    objects += [(2, sid, struct.pack('<IBI', 0, 0, 4000)), (3, aid, struct.pack('<HI', 0, sid)), (4, module.fnv1_32(event), struct.pack('<II', 1, aid))]
hirc = struct.pack('<I', len(objects)) + b''.join(struct.pack('<BII', kind, len(body) + 4, oid) + body for kind, oid, body in objects)
def section(tag, body): return tag + struct.pack('<I', len(body)) + body
entries[module.EVENTS_BANK] = section(b'HIRC', hirc)
entries[module.AUDIO_BANK] = section(b'DIDX', struct.pack('<III', 4000, 0, len(pcm))) + section(b'DATA', pcm)
# Half the entries use zstd, the others use uncompressed WAD entries.
head = b'RW\x03\x00' + bytes(264) + struct.pack('<I', len(entries))
offset = len(head) + 32 * len(entries)
toc, payload = b'', b''
for index, (name, raw) in enumerate(entries.items()):
    kind = 3 if index % 2 else 0
    encoded = zstd.compress(raw) if kind else raw
    toc += struct.pack('<QIIIBBHQ', module.xxh64(name.encode()), offset, len(encoded), len(raw), kind, 0, 0, 0)
    payload += encoded; offset += len(encoded)
archive = game / module.WAD_REL
archive.parent.mkdir(parents=True, exist_ok=True)
archive.write_bytes(head + toc + payload)
# Fixture WEMs are PCM WAVs; a stub decoder copies them. ffmpeg still processes every real WAV.
decoder.write_text('#!' + sys.executable + '\nimport shutil,sys\nshutil.copyfile(sys.argv[-1],sys.argv[sys.argv.index("-o")+1])\n')
decoder.chmod(0o755)
