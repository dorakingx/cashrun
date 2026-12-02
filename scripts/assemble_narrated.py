"""Narrated cut: per-scene video from the Playwright recording (timeline.json), Gemini narration WAV placed
LEAD s into its scene, last frame held if the voice needs longer, 48 kHz stereo mix, two-pass loudnorm
(-16 LUFS, TP -1.5 dBTP, linear), external SRT timed to the real voice (sentence cues, <= 84 chars). No burned-in
captions. Outputs: artifacts/video/cashrun.narrated.mp4, cashrun.narrated.en.srt, qc/narrated-report.json."""
import json, os, re, subprocess
V, A = 'artifacts/video', 'artifacts/audio'
LEAD, TAIL, FADE = 0.4, 0.6, 0.12
tl = json.load(open(f'{V}/timeline.json'))
nar = {s['id']: s['text'] for s in json.load(open(f'{A}/narration.json'))['scenes']}
raw = f'{V}/cashrun.raw.webm'
work = f'{V}/raw/narrated'; os.makedirs(work, exist_ok=True); os.makedirs(f'{V}/qc', exist_ok=True)
ff = lambda *a: subprocess.run(['ffmpeg', '-y', '-v', 'error', *a], check=True)
probe = lambda f: float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], capture_output=True, text=True).stdout)
def ts(t):
    ms = int(round(t * 1000)); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f'{h:02}:{m:02}:{s:02},{ms:03}'
def cues_for(text, maxlen=84):
    out = []
    for sent in re.findall(r'[^.?!]+[.?!]+', text) or [text]:
        sent, cur = sent.strip(), ''
        for w in sent.split():
            if len(cur) + len(w) + 1 > maxlen and cur: out.append(cur); cur = w
            else: cur = (cur + ' ' + w).strip()
        if cur: out.append(cur)
    return out
vclips, aclips, srt, scenes, t, n = [], [], [], [], 0.0, 1
for sc in tl['scenes']:
    wav = f'{A}/scenes/{sc["id"]}.wav'
    voice = probe(wav)
    vlen = sc['end'] - sc['start']
    L = max(vlen, LEAD + voice + TAIL); hold = L - vlen
    vout, aout = f'{work}/{sc["id"]}.mp4', f'{work}/{sc["id"]}.wav'
    vf = 'fps=30' + (f',tpad=stop_mode=clone:stop_duration={hold:.3f}' if hold > 0.01 else '') + f',fade=t=in:st=0:d={FADE},fade=t=out:st={L - FADE:.3f}:d={FADE},format=yuv420p'
    ff('-ss', f'{sc["start"]:.3f}', '-to', f'{sc["end"]:.3f}', '-i', raw, '-vf', vf, '-an', '-t', f'{L:.3f}', '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p', vout)
    ff('-i', wav, '-af', f'aresample=48000,aformat=sample_fmts=s16:channel_layouts=stereo,adelay={int(LEAD * 1000)}:all=1,apad,atrim=0:{L:.3f}', '-ar', '48000', '-ac', '2', aout)
    vclips.append(vout); aclips.append(aout)
    parts = cues_for(nar[sc['id']]); total = sum(len(p) for p in parts); c0 = LEAD
    caps = []
    for p in parts:
        d = voice * len(p) / total; caps.append((t + c0, t + c0 + d - 0.04, p)); c0 += d
    for a, b, p in caps: srt.append(f'{n}\n{ts(a)} --> {ts(b)}\n{p}\n'); n += 1
    scenes.append({'id': sc['id'], 'editStart': round(t, 3), 'editEnd': round(t + L, 3), 'voice': round(voice, 3), 'heldLastFrame': round(hold, 3)})
    print(f'{sc["id"]}: video {vlen:.2f}s voice {voice:.2f}s -> {L:.2f}s' + (f' (held {hold:.2f}s)' if hold > 0.01 else ''))
    t += L
open(f'{work}/v.txt', 'w').write('\n'.join(f"file '{os.path.abspath(c)}'" for c in vclips))
open(f'{work}/a.txt', 'w').write('\n'.join(f"file '{os.path.abspath(c)}'" for c in aclips))
ff('-f', 'concat', '-safe', '0', '-i', f'{work}/v.txt', '-c', 'copy', f'{work}/video.mp4')
ff('-f', 'concat', '-safe', '0', '-i', f'{work}/a.txt', '-c', 'pcm_s16le', '-ar', '48000', f'{work}/mix.wav')
err = subprocess.run(['ffmpeg', '-hide_banner', '-i', f'{work}/mix.wav', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], capture_output=True, text=True).stderr
m = json.loads(err[err.rindex('{'):err.rindex('}') + 1])
out = f'{V}/cashrun.narrated.mp4'
ff('-i', f'{work}/video.mp4', '-i', f'{work}/mix.wav', '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
   '-af', f"loudnorm=I=-16:TP=-1.5:LRA=11:measured_I={m['input_i']}:measured_LRA={m['input_lra']}:measured_TP={m['input_tp']}:measured_thresh={m['input_thresh']}:offset={m['target_offset']}:linear=true,aresample=48000",
   '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-shortest', '-movflags', '+faststart', out)
open(f'{V}/cashrun.narrated.en.srt', 'w', encoding='utf-8').write('\n'.join(srt))
# QC: duration, streams, loudness of the final file, SRT order
dur = probe(out)
err2 = subprocess.run(['ffmpeg', '-hide_banner', '-i', out, '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json', '-f', 'null', '-'], capture_output=True, text=True).stderr
q = json.loads(err2[err2.rindex('{'):err2.rindex('}') + 1])
st = json.loads(subprocess.run(['ffprobe', '-v', 'error', '-print_format', 'json', '-show_streams', out], capture_output=True, text=True).stdout)['streams']
times = [(float(a), float(b)) for a, b in [[sum(float(x) * k for x, k in zip(re.split('[:,]', v)[:3] + [re.split('[:,]', v)[3]], [3600, 60, 1, 0.001])) for v in l.split(' --> ')] for l in re.findall(r'\d\d:\d\d:\d\d,\d\d\d --> \d\d:\d\d:\d\d,\d\d\d', '\n'.join(srt))]]
ordered = all(a < b for a, b in times) and all(times[i][1] <= times[i + 1][0] for i in range(len(times) - 1)) and times[-1][1] <= dur
rep = {'file': out, 'duration_s': round(dur, 2), 'limit_s': 180, 'within_limit': dur <= 180,
       'video': [{'codec': s['codec_name'], 'size': f"{s.get('width')}x{s.get('height')}", 'fps': s.get('r_frame_rate')} for s in st if s['codec_type'] == 'video'],
       'audio': [{'codec': s['codec_name'], 'rate': s.get('sample_rate'), 'channels': s.get('channels')} for s in st if s['codec_type'] == 'audio'],
       'loudness': {'integrated_LUFS': q['input_i'], 'true_peak_dBTP': q['input_tp'], 'target': '-16 LUFS, <= -1.5 dBTP'},
       'subtitle_streams_in_mp4': sum(1 for s in st if s['codec_type'] == 'subtitle'), 'srt': {'cues': len(times), 'ordered_non_overlapping_within_duration': ordered, 'max_chars': max(len(c.split('\n')[2]) for c in srt)},
       'narration': 'AI voice, Gemini TTS (gemini-3.8-flash-tts, Kore); disclosed on the end card', 'scenes': scenes, 'loudnorm_pass1': m}
json.dump(rep, open(f'{V}/qc/narrated-report.json', 'w'), indent=1)
print(json.dumps({k: rep[k] for k in ['duration_s', 'within_limit', 'loudness', 'srt', 'subtitle_streams_in_mp4']}, indent=1))
