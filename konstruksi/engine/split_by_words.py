"""Split narration into per-scene clips using word timings from a transcript (ElevenLabs Scribe words.json).

  python3 konstruksi/engine/split_by_words.py combo.mp3 words.json work/k-<slug> --story konstruksi/stories/<slug>.json

More reliable than split_audio.py: scene k ends after its last word, so cuts never land mid-sentence.
Needs the transcript to have the same number of words as the scene texts (it checks and stops if not).
"""
import argparse
import json
import subprocess

ap = argparse.ArgumentParser()
ap.add_argument("audio")
ap.add_argument("words")
ap.add_argument("outdir")
ap.add_argument("--story", required=True)
a = ap.parse_args()

scenes = json.load(open(a.story, encoding="utf-8"))["scenes"]
data = json.load(open(a.words, encoding="utf-8"))
words = [w for w in (data["words"] if isinstance(data, dict) else data) if w.get("type", "word") == "word"]
counts = [len(s["text"].split()) for s in scenes]
if sum(counts) != len(words):
    raise SystemExit(f"word count mismatch: story {sum(counts)} vs transcript {len(words)}")
dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", a.audio],
                           capture_output=True, text=True).stdout)
bounds, i = [0.0], 0
for c in counts[:-1]:
    i += c
    bounds.append((words[i - 1]["end"] + words[i]["start"]) / 2)
bounds.append(dur)
for n, (s, e) in enumerate(zip(bounds, bounds[1:]), 1):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", a.audio, "-ss", f"{s:.3f}", "-to", f"{e:.3f}",
                    "-c:a", "libmp3lame", "-q:a", "2", f"{a.outdir}/{n:02d}.mp3"], check=True)
    print(f"scene {n:2d}: {s:6.2f}-{e:6.2f}s ({e - s:4.1f}s) {scenes[n - 1]['text'][:40]}")
