"""Build the deliverable video from the Playwright recording:
master MP4 (H.264, CRF 19, yuv420p, 30 fps, faststart, no burned-in captions) + external English SRT
from docs/demo-scenes.json and artifacts/video/timeline.json, then QC (ffprobe, per-scene frames, contact sheet).
Narration audio is not included (pending the AI-voice decision); the MP4 carries a silent AAC track so
players and upload sites treat it as a normal video."""
import json, subprocess, sys, os, math, re
V = 'artifacts/video'
os.makedirs(f'{V}/qc', exist_ok=True)
tl = json.load(open(f'{V}/timeline.json'))
scenes = {s['id']: s for s in json.load(open('docs/demo-scenes.json'))['scenes']}
raw = f'{V}/cashrun.raw.webm'
master = f'{V}/cashrun.master.mp4'
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', raw, '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
                '-shortest', '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '19',
                '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', master], check=True)
probe = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', master], capture_output=True, text=True).stdout)
dur = float(probe['format']['duration'])

def fmt(t):
    ms = int(round(t * 1000)); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f'{h:02}:{m:02}:{s:02},{ms:03}'
def chunks(text, maxlen=84):
    words, out, cur = text.split(), [], ''
    for w in words:
        if len(cur) + len(w) + 1 > maxlen and cur: out.append(cur); cur = w
        else: cur = (cur + ' ' + w).strip()
    if cur: out.append(cur)
    return out
cues = []
for m in tl['scenes']:
    parts = chunks(scenes[m['id']]['text'])
    start, end = m['start'] + 0.3, min(m['end'], dur) - 0.2
    total = sum(len(p) for p in parts)
    t = start
    for p in parts:
        d = (end - start) * len(p) / total
        cues.append((t, t + d - 0.05, p)); t += d
srt = '\n'.join(f'{i}\n{fmt(a)} --> {fmt(b)}\n{txt}\n' for i, (a, b, txt) in enumerate(cues, 1))
open(f'{V}/cashrun.en.srt', 'w', encoding='utf-8').write(srt)
# checks
ok_order = all(a < b for a, b, _ in cues) and all(cues[i][1] <= cues[i + 1][0] for i in range(len(cues) - 1)) and cues[-1][1] <= dur
for m in tl['scenes']:
    t = (m['start'] + m['end']) / 2
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', f'{t:.2f}', '-i', master, '-frames:v', '1', '-vf', 'scale=640:-1', f'{V}/qc/{m["id"]}.jpg'], check=True)
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', master, '-vf', 'fps=1/8,scale=384:-1,tile=4x6', '-frames:v', '1', f'{V}/qc/contact-sheet.jpg'], check=True)
vs = [s for s in probe['streams'] if s['codec_type'] == 'video'][0]; au = [s for s in probe['streams'] if s['codec_type'] == 'audio']
report = {
  'master': master, 'bytes': os.path.getsize(master), 'duration_s': round(dur, 2), 'limit_s': 180, 'within_limit': dur <= 180,
  'video': {'codec': vs['codec_name'], 'size': f"{vs['width']}x{vs['height']}", 'fps': vs['r_frame_rate'], 'pix_fmt': vs['pix_fmt']},
  'audio': [{'codec': a['codec_name'], 'rate': a['sample_rate'], 'note': 'silent track (no narration yet)'} for a in au],
  'subtitle_streams_in_mp4': sum(1 for s in probe['streams'] if s['codec_type'] == 'subtitle'),
  'srt': {'cues': len(cues), 'ordered_non_overlapping_within_duration': ok_order},
  'scenes': [{'id': m['id'], 'start': round(m['start'], 2), 'end': round(m['end'], 2), 'planned_min': m['planned_min_seconds'], 'actual': round(m['end'] - m['start'], 2)} for m in tl['scenes']],
}
json.dump(report, open(f'{V}/qc/report.json', 'w'), indent=1)
print(json.dumps({k: report[k] for k in ['duration_s', 'within_limit', 'video', 'audio', 'subtitle_streams_in_mp4', 'srt']}, indent=1))
