#!/usr/bin/env python3
"""Adapted from lolPing (MIT, darrenprx); see lolPing-LICENSE.
Extracts signal sounds and textures from a local League of Legends install.

Requirements:
  * Python 3.14+ (uses the built-in compression.zstd module)
  * ffmpeg on PATH
  * vgmstream-cli (https://github.com/vgmstream/vgmstream/releases), passed with --vgmstream
  * Pillow

Examples:
  py -3.14 scripts/ping-extract/extract.py --league "C:/Riot Games/League of Legends" --out C:/private/signals --vgmstream C:/tools/vgmstream/vgmstream-cli.exe
"""
import argparse
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

from compression import zstd

WAD_REL = Path('Game/DATA/FINAL/Maps/Shipping/Common.wad.client')
BANK_DIR = 'assets/sounds/wwise2016/sfx/shared/'
EVENTS_BANK = BANK_DIR + 'hud_global_events.bnk'
AUDIO_BANK = BANK_DIR + 'hud_global_audio.bnk'

# Output wav name -> Wwise event, matching the scene's asset aliases.
SOUNDS = {
    'SRP_12': 'Play_sfx_hud_base_Pings_SRP_12',              # danger
    'SRP_9': 'Play_sfx_hud_base_Pings_SRP_9',                # push
    'OnMyWay': 'Play_sfx_hud_base_Pings_OnMyWay',            # on my way
    'SRP_4': 'Play_sfx_hud_base_Pings_SRP_4',                # all in
    'ComeHere': 'Play_sfx_hud_base_Pings_ComeHere',          # assist me
    'SRP_7': 'Play_sfx_hud_base_Pings_SRP_7',                # need vision
    'MIA': 'Play_sfx_hud_base_Pings_MIA',                    # enemy missing
    'AreaIsWarded': 'Play_sfx_hud_base_Pings_AreaIsWarded',  # enemy vision
    'Base': 'Play_sfx_hud_base_Pings_Base',                  # generic
    'button': 'Play_sfx_hud_base_Pings_button',              # wheel tick
}

# ---- xxHash64 (WAD path hashes) ----
M64 = (1 << 64) - 1
P1, P2, P3, P4, P5 = 11400714785074694791, 14029467366897019727, 1609587929392839161, 9650029242287828579, 2870177450012600261


def _rotl(x, r):
    return ((x << r) | (x >> (64 - r))) & M64


def _round(acc, inp):
    return (_rotl((acc + inp * P2) & M64, 31) * P1) & M64


def _merge(acc, val):
    return (((acc ^ _round(0, val)) * P1) + P4) & M64


def xxh64(data: bytes, seed: int = 0) -> int:
    n, i = len(data), 0

    def u64(k):
        return int.from_bytes(data[k:k + 8], 'little')

    if n >= 32:
        v1, v2, v3, v4 = (seed + P1 + P2) & M64, (seed + P2) & M64, seed, (seed - P1) & M64
        while i + 32 <= n:
            v1, v2, v3, v4 = _round(v1, u64(i)), _round(v2, u64(i + 8)), _round(v3, u64(i + 16)), _round(v4, u64(i + 24))
            i += 32
        h = (_rotl(v1, 1) + _rotl(v2, 7) + _rotl(v3, 12) + _rotl(v4, 18)) & M64
        for v in (v1, v2, v3, v4):
            h = _merge(h, v)
    else:
        h = (seed + P5) & M64
    h = (h + n) & M64
    while i + 8 <= n:
        h = ((_rotl(h ^ _round(0, u64(i)), 27) * P1) + P4) & M64
        i += 8
    if i + 4 <= n:
        h = ((_rotl(h ^ ((int.from_bytes(data[i:i + 4], 'little') * P1) & M64), 23) * P2) + P3) & M64
        i += 4
    while i < n:
        h = (_rotl(h ^ ((data[i] * P5) & M64), 11) * P1) & M64
        i += 1
    h ^= h >> 33
    h = (h * P2) & M64
    h ^= h >> 29
    h = (h * P3) & M64
    h ^= h >> 32
    return h


# ---- WAD v3 ----
def wad_read(wad: Path, wanted: list[str], partial=False) -> dict[str, bytes]:
    by_hash = {xxh64(p.lower().encode()): p for p in wanted}
    out: dict[str, bytes] = {}
    with open(wad, 'rb') as f:
        magic, major, _minor = struct.unpack('<2sBB', f.read(4))
        if magic != b'RW' or major < 3:
            raise SystemExit(f'{wad}: unsupported WAD version {major}')
        f.read(256 + 8)  # signature + checksum
        (count,) = struct.unpack('<I', f.read(4))
        entries = [struct.unpack('<QIIIBBHQ', f.read(32)) for _ in range(count)]
        for path_hash, offset, csize, _size, type_byte, _dup, _first, _checksum in entries:
            if path_hash not in by_hash:
                continue
            f.seek(offset)
            raw = f.read(csize)
            kind = type_byte & 0xF
            if kind == 0:
                data = raw
            elif kind in (3, 4):
                start = raw.find(b'\x28\xb5\x2f\xfd')  # zstd frame magic; type 4 may start with raw bytes
                data = (raw[:start] + zstd.decompress(raw[start:])) if start > 0 else zstd.decompress(raw)
            else:
                raise SystemExit(f'{by_hash[path_hash]}: unsupported WAD entry type {kind}')
            out[by_hash[path_hash]] = data
    missing = sorted(set(wanted) - set(out))
    if missing and not partial:
        raise SystemExit(f'not found in {wad.name}: {missing}')
    return out


# ---- Wwise banks ----
def fnv1_32(s: str) -> int:
    h = 2166136261
    for c in s.lower().encode():
        h = ((h * 16777619) & 0xFFFFFFFF) ^ c
    return h


def bnk_sections(data: bytes):
    i = 0
    while i + 8 <= len(data):
        tag, n = struct.unpack_from('<4sI', data, i)
        yield tag, data[i + 8:i + 8 + n]
        i += 8 + n


def parse_hirc(data: bytes) -> dict[int, tuple[int, bytes]]:
    objs: dict[int, tuple[int, bytes]] = {}
    for tag, body in bnk_sections(data):
        if tag != b'HIRC':
            continue
        (n,) = struct.unpack_from('<I', body)
        j = 4
        for _ in range(n):
            obj_type, size, oid = struct.unpack_from('<BII', body, j)
            objs[oid] = (obj_type, body[j + 9:j + 5 + size])
            j += 5 + size
    return objs


def parse_media(data: bytes) -> dict[int, bytes]:
    index: list[tuple[int, int, int]] = []
    blob = b''
    for tag, body in bnk_sections(data):
        if tag == b'DIDX':
            index = [struct.unpack_from('<III', body, k) for k in range(0, len(body), 12)]
        elif tag == b'DATA':
            blob = body
    return {wid: blob[off:off + size] for wid, off, size in index}


SOUND_OBJ, ACTION, EVENT, RANSEQ, SWITCH, ACTOR_MIXER, LAYER, AUDIO_DEVICE = 2, 3, 4, 5, 6, 7, 9, 14


def event_media(objs: dict[int, tuple[int, bytes]], event_name: str) -> list[int]:
    """Walks event -> action -> containers -> sounds. Returns embedded media ids, one per layer."""

    def ids_in(body: bytes) -> set[int]:
        return {struct.unpack_from('<I', body, k)[0] for k in range(len(body) - 3)}

    def walk(oid: int, seen: set[int]) -> list[int]:
        if oid in seen or oid not in objs:
            return []
        seen.add(oid)
        obj_type, body = objs[oid]
        if obj_type == SOUND_OBJ:
            return [struct.unpack_from('<I', body, 5)[0]]  # pluginId u32, streamType u8, sourceId u32
        if obj_type == ACTION:
            return walk(struct.unpack_from('<I', body, 2)[0], seen)  # actionType u16, target u32
        if obj_type in (EVENT, RANSEQ, SWITCH, LAYER):
            found: list[int] = []
            for ref in sorted(ids_in(body)):
                if ref in objs and objs[ref][0] not in (ACTOR_MIXER, AUDIO_DEVICE):
                    found += walk(ref, seen)
            return found
        return []

    eid = fnv1_32(event_name)
    if eid not in objs:
        raise SystemExit(f'event {event_name} not found in {EVENTS_BANK}')
    return list(dict.fromkeys(walk(eid, set())))


def decode_and_mix(media: dict[int, bytes], ids: list[int], out: Path, vgmstream: str, tmp: Path) -> None:
    wavs = []
    for wid in ids:
        if wid not in media:
            raise SystemExit(f'media {wid} is not embedded in {AUDIO_BANK}')
        wem, wav = tmp / f'{wid}.wem', tmp / f'{wid}.wav'
        wem.write_bytes(media[wid])
        subprocess.run([vgmstream, '-o', str(wav), str(wem)], check=True, capture_output=True)
        wavs.append(wav)
    cmd = ['ffmpeg', '-hide_banner', '-loglevel', 'error', '-y']
    for w in wavs:
        cmd += ['-i', str(w)]
    if len(wavs) > 1:  # layer containers play their children together; limit to avoid clipping
        cmd += ['-filter_complex', f'amix=inputs={len(wavs)}:normalize=0:duration=longest,alimiter=limit=0.89:level=false']
    cmd.append(str(out))
    subprocess.run(cmd, check=True)


# The local game's minimap textures, aliased to the filenames the scene uses.
# Path names checked against CommunityDragon/Data; no game bytes are distributed.
TEXTURES = {
    'retreat': ['pingwheel_retreatrender'],
    'push': ['push', 'pingwheel_pushrender'],
    'on_my_way_new': ['omw'],
    'all_in': ['all_in'],
    'assist': ['assist_me'],
    'need_ward': ['need_vision'],
    'mia_new': ['enemy_missing'],
    'area_is_warded_small_red_new': ['enemy_vision', 'pingwheel_enemyvisionrender'],
    'ping': ['generic_ping'],
}


def texture_image(raw: bytes):
    import io
    from PIL import Image
    if raw.startswith(b'DDS '):
        return Image.open(io.BytesIO(raw)).convert('RGBA')
    if len(raw) < 12 or raw[:4] != b'TEX\0':
        raise ValueError('unsupported texture header')
    width, height, depth, fmt, kind, flags = struct.unpack_from('<HHBBBB', raw, 4)
    if not (0 < width <= 4096 and 0 < height <= 4096) or depth != 1 or kind != 0:
        raise ValueError('unsupported texture dimensions')
    if fmt == 20:
        size = width * height * 4
        if len(raw) < 12 + size:
            raise ValueError('truncated texture')
        return Image.frombytes('RGBA', (width, height), raw[-size:], 'raw', 'BGRA')
    fourcc = {10: b'DXT1', 11: b'DXT1', 12: b'DXT5', 13: b'DX10'}.get(fmt)
    if not fourcc:
        raise ValueError('unsupported texture format')
    size = ((width + 3) // 4) * ((height + 3) // 4) * (8 if fmt in (10, 11) else 16)
    if len(raw) < 12 + size:
        raise ValueError('truncated texture')
    # TEX mip levels are stored smallest first; the full resolution level is last.
    header = bytearray(128)
    header[:4] = b'DDS '
    struct.pack_into('<7I', header, 4, 124, 0x81007, height, width, size, 0, 1)
    struct.pack_into('<II4s', header, 76, 32, 4, fourcc)
    struct.pack_into('<I', header, 108, 0x1000)
    dx10 = struct.pack('<5I', 99, 3, 0, 1, 0) if fmt == 13 else b''
    return Image.open(io.BytesIO(bytes(header) + dx10 + raw[-size:])).convert('RGBA')


def extract_textures(league: Path, out: Path):
    prefix = 'assets/ux/minimap/pings/'
    wanted = [f'{prefix}{name}.{ext}' for name in TEXTURES for ext in ('tex', 'dds')]
    common = league / WAD_REL
    archives = [common] + sorted(p for p in (league / 'Game/DATA/FINAL').rglob('*.wad.client') if p != common)
    found = {}
    for archive in archives:
        remaining = [p for p in wanted if p.rsplit('/', 1)[-1].rsplit('.', 1)[0] not in found]
        if not remaining:
            break
        for name, raw in wad_read(archive, remaining, partial=True).items():
            stem = Path(name).stem
            if stem not in found:
                found[stem] = texture_image(raw)
    if set(found) != set(TEXTURES):
        raise ValueError('required signal textures missing from local install')
    for name, aliases in TEXTURES.items():
        for alias in aliases:
            found[name].save(out / f'{alias}.png')
    # Preserve the two-piece animation using halves of the installed All In texture.
    from PIL import Image
    image = found['all_in']
    for index, (left, right) in enumerate(((0, image.width // 2), (image.width // 2, image.width)), 1):
        half = Image.new('RGBA', image.size)
        half.paste(image.crop((left, 0, right, image.height)), (left, 0))
        half.save(out / f'pingwheel_allin_render_0{index}.png')


def main():
    ap = argparse.ArgumentParser(description='Extract signal assets from the local game; never downloads media.')
    ap.add_argument('--league', required=True, type=Path)
    ap.add_argument('--out', required=True, type=Path)
    ap.add_argument('--vgmstream', default='vgmstream-cli')
    args = ap.parse_args()
    if not shutil.which('ffmpeg') or not shutil.which(args.vgmstream):
        raise SystemExit('ffmpeg and vgmstream-cli must be installed')
    from PIL import Image  # Check dependency before reading game archives.
    args.out.mkdir(parents=True, exist_ok=True)
    extract_textures(args.league, args.out)
    files = wad_read(args.league / WAD_REL, [EVENTS_BANK, AUDIO_BANK])
    objs, media = parse_hirc(files[EVENTS_BANK]), parse_media(files[AUDIO_BANK])
    with tempfile.TemporaryDirectory(dir=args.out) as td:
        for name, event in SOUNDS.items():
            if name != 'Base':
                decode_and_mix(media, event_media(objs, event), args.out / f'{name}.wav', args.vgmstream, Path(td))
    print('local signal assets extracted')


if __name__ == '__main__':
    main()
