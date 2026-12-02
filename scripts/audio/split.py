"""Split one narration WAV (all scenes in one TTS request) into per-scene WAVs at the pauses that best match
each scene's share of the script (characters), then report expected vs chosen cut points for review.
Usage: python3 scripts/audio/split.py [--dry]"""
import json, re, subprocess, sys
A = 'artifacts/audio'
src = f'{A}/scenes/all.wav'
nar = json.load(open(f'{A}/narration.json'))['scenes']
log = subprocess.run(['ffmpeg', '-hide_banner', '-i', src, '-af', 'silencedetect=noise=-40dB:d=0.3', '-f', 'null', '-'], capture_output=True, text=True).stderr
starts = [float(x) for x in re.findall(r'silence_start: ([0-9.]+)', log)]
ends = [(float(a), float(b)) for a, b in re.findall(r'silence_end: ([0-9.]+) \| silence_duration: ([0-9.]+)', log)]
sil = [(s, e, d) for s, (e, d) in zip(starts, ends)]
dur = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src], capture_output=True, text=True).stdout)
speech0 = sil[0][1] if sil and sil[0][0] < 0.05 else 0.0
speech1 = sil[-1][0] if sil and sil[-1][1] >= dur - 0.05 else dur
chars = [len(s['text']) for s in nar]; total = sum(chars)
cuts, acc, prev = [], 0, speech0
for i, c in enumerate(chars[:-1]):
    acc += c
    exp = speech0 + (speech1 - speech0) * acc / total
    cand = [(abs((s + e) / 2 - exp) - 1.5 * d, s, e, d) for s, e, d in sil if (s + e) / 2 > prev + 1 and d >= 0.45]
    score, s, e, d = min(cand)
    cut = (s + e) / 2
    cuts.append({'after': nar[i]['id'], 'expected': round(exp, 2), 'cut': round(cut, 2), 'pause': round(d, 2)})
    prev = cut
for c in cuts: print(c)
if '--dry' in sys.argv: sys.exit(0)
bounds = [speech0 - 0.05] + [c['cut'] for c in cuts] + [speech1 + 0.05]
for i, s in enumerate(nar):
    a, b = max(0, bounds[i]), bounds[i + 1]
    subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', src, '-ss', f'{a:.3f}', '-to', f'{b:.3f}', '-af', 'silenceremove=start_periods=1:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_threshold=-45dB,areverse', f'{A}/scenes/{s["id"]}.wav'], check=True)
    d = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f'{A}/scenes/{s["id"]}.wav'], capture_output=True, text=True).stdout)
    print(f'{s["id"]}: {d:.2f} s ({len(s["text"].split())} words, {len(s["text"].split()) / d * 60:.0f} wpm)')
json.dump({'source': 'all.wav (one TTS request)', 'cuts': cuts}, open(f'{A}/split.json', 'w'), indent=1)
