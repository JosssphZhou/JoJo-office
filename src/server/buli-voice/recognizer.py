"""Bounded PCM over stdin/stdout, entirely in memory. No microphone, file recording or network."""
import base64
import json
import sys
import subprocess
from pathlib import Path
import numpy as np
import sherpa_onnx

root = Path(sys.argv[1])
k = root / 'kws'
a = root / 'sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17'
# One thread: a window is about 30 ms of work either way, and a second thread only spins (three times the CPU for it).
spotter = sherpa_onnx.KeywordSpotter(
    tokens=str(k / 'tokens.txt'),
    encoder=str(k / 'encoder-epoch-13-avg-2-chunk-16-left-64.onnx'),
    decoder=str(k / 'decoder-epoch-13-avg-2-chunk-16-left-64.onnx'),
    joiner=str(k / 'joiner-epoch-13-avg-2-chunk-16-left-64.onnx'),
    keywords_file=str(k / 'buli.txt'), keywords_score=1, keywords_threshold=.25, num_threads=1,
)
asr = sherpa_onnx.OfflineRecognizer.from_sense_voice(
    model=str(a / 'model.int8.onnx'), tokens=str(a / 'tokens.txt'),
    language='zh', use_itn=True, num_threads=2,
)
# Qwen runs as a new process for every call and maps its model from disk. Under memory pressure macOS drops those
# pages within a minute, and the next check then takes about 4 s instead of half a second. A helper process holds the
# model mapped and touches it every 10 s (about 20 ms each time) while this recognizer runs; it leaves with it.
KEEP_WARM = '''
import mmap, os, sys, time
parent = os.getppid()
with open(sys.argv[1], 'rb') as f:
    m = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
    while os.getppid() == parent:
        for i in range(0, len(m), 16384): m[i]
        time.sleep(10)
'''
subprocess.Popen([sys.executable, '-c', KEEP_WARM, str(root / 'qwen' / 'model.safetensors')],
    stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
print(json.dumps({'ready': True}), flush=True)
for line in sys.stdin:
    try:
        message = json.loads(line)
        data = base64.b64decode(message['pcm'], validate=True)
        if not 4800 <= len(data) <= 480000 or len(data) % 2:
            raise ValueError('invalid PCM')
        samples = np.frombuffer(data, dtype='<i2').astype(np.float32) / 32768
        peak = max(float(np.max(np.abs(samples))), .01)
        keyword = False
        waking = message.get('wake', True)
        if waking and len(samples) <= 32000:
            stream = spotter.create_stream()
            padded = np.concatenate([np.zeros(8000, dtype=np.float32),
                samples * (.4 / peak), np.zeros(16000, dtype=np.float32)])
            for start in range(0, len(padded), 1600):
                stream.accept_waveform(16000, padded[start:start+1600])
                while spotter.is_ready(stream):
                    spotter.decode_stream(stream)
                    if spotter.get_result(stream):
                        keyword = True
                        spotter.reset_stream(stream)
        text = ''
        if keyword:
            # Heard by the keyword model: the dog reacts now, while Qwen checks the whole call.
            print(json.dumps({'heard': True}), flush=True)
            # The fast recognizer confuses isolated names. Verify the complete utterance with Qwen.
            result = subprocess.run([str(root / 'qwen_asr'), '-d', str(root / 'qwen'),
                '--stdin', '--language', 'Chinese', '--prompt', '词汇：宠物狗的名字是不理。',
                '--silent', '-t', '2'], input=(samples * (.9 / peak) * 32767).astype('<i2').tobytes(),
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=15, check=True)
            text = result.stdout.decode('utf-8').strip()
        elif not waking:
            stream = asr.create_stream()
            stream.accept_waveform(16000, samples)
            asr.decode_stream(stream)
            text = stream.result.text
        print(json.dumps({'keyword': keyword, 'text': text, 'seconds': len(samples)/16000}), flush=True)
    except Exception:
        print(json.dumps({'error': 'recognition'}), flush=True)
