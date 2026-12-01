"""Per-line TTS synthesis + full-skit assembly, extracted from
skit_creator9i.py's generate_audio_events/assemble_and_save_audio, adapted
to read/write persistent per-line take files instead of one-shot temp files."""
import itertools
import json
import os
import sys

from pydub import AudioSegment
from pydub.effects import normalize

import project_store

_HERE = os.path.dirname(os.path.abspath(__file__))
TRANSCRIPT_CACHE_FILE = os.path.join(_HERE, "transcript_cache.json")


def _log_to_stderr(*args, **kwargs):
    # F5TTS.infer defaults to show_info=print, which would corrupt the
    # worker's stdout JSON-IPC stream. Redirect its progress chatter to
    # stderr instead.
    kwargs["file"] = sys.stderr
    print(*args, **kwargs)


def _load_transcript_cache():
    if os.path.exists(TRANSCRIPT_CACHE_FILE):
        with open(TRANSCRIPT_CACHE_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    return {}


def _save_transcript_cache(cache):
    with open(TRANSCRIPT_CACHE_FILE, "w", encoding="utf-8") as f:
        json.dump(cache, f, indent=2)


def transcribe_voice(f5_model, ref_audio_path):
    cache = _load_transcript_cache()
    mod_time = os.path.getmtime(ref_audio_path)
    entry = cache.get(ref_audio_path)
    if entry and entry.get("mod_time") == mod_time:
        return entry["transcript"]

    transcript = f5_model.transcribe(ref_audio_path)
    cache[ref_audio_path] = {"transcript": transcript, "mod_time": mod_time}
    _save_transcript_cache(cache)
    return transcript


def ensure_character_ref_text(f5_model, project, character):
    char = project["characters"][character]
    if not char.get("refText"):
        char["refText"] = transcribe_voice(f5_model, char["refAudio"])
    return char["refText"]


def synthesize_line(f5_model, project_dir, project, line_id):
    line = project_store.find_line(project, line_id)
    if line["type"] != "dialogue":
        raise ValueError(f"Line {line_id} is not a dialogue line")

    char = project["characters"][line["speaker"]]
    ref_text = ensure_character_ref_text(f5_model, project, line["speaker"])

    out_path = project_store.take_path(project_dir, line_id)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)

    nfe_step = line.get("nfeStep") or 64
    f5_model.infer(
        ref_file=char["refAudio"],
        ref_text=ref_text,
        gen_text=line["text"],
        speed=line.get("speed") or char["speed"],
        file_wave=out_path,
        seed=line.get("seed") if line.get("seed") is not None else char["seed"],
        nfe_step=nfe_step,
        cfg_strength=line.get("cfgStrength") or 2.0,
        sway_sampling_coef=0 if nfe_step >= 64 else -1,
        show_info=_log_to_stderr,
    )
    project_store.mark_take_rendered(project_dir, line)
    return line


def load_laugh_cycle(laughs_dir=project_store.LAUGHS_DIR):
    if not os.path.isdir(laughs_dir):
        return None
    tracks = []
    for filename in sorted(os.listdir(laughs_dir)):
        if filename.lower().endswith(".mp3"):
            tracks.append(AudioSegment.from_mp3(os.path.join(laughs_dir, filename)))
    if not tracks:
        return None
    return itertools.cycle(tracks)


def render_project(f5_model, project_dir, project, laugh_cycle, on_synthesized=None):
    """Synthesizes any stale dialogue lines, then assembles every current
    take + laugh cues + intro/ender into a final MP3. Returns
    (render_path, lines_synthesized_count)."""
    synth_count = 0
    for line in project["lines"]:
        if line["type"] == "dialogue" and project_store.line_is_stale(line):
            synthesize_line(f5_model, project_dir, project, line["id"])
            synth_count += 1
            if on_synthesized:
                on_synthesized(line["id"])

    audio_settings = project["audioSettings"]
    intro_bed = AudioSegment.from_file(audio_settings["introFile"])
    ender_segment = AudioSegment.from_file(audio_settings["enderFile"])
    pause = AudioSegment.silent(duration=200)

    dialogue_only_track = AudioSegment.empty()
    laugh_timestamps = []
    for line in project["lines"]:
        if line["type"] == "dialogue":
            take_full_path = os.path.join(project_dir, line["takeFile"])
            dialogue_only_track += AudioSegment.from_wav(take_full_path) + pause
        elif line["type"] == "laugh":
            laugh_timestamps.append(len(dialogue_only_track))

    final_dialogue_track = dialogue_only_track
    if laugh_cycle:
        for timestamp in laugh_timestamps:
            laugh_segment = next(laugh_cycle) - 4
            final_dialogue_track = final_dialogue_track.overlay(laugh_segment, position=timestamp)

    initial_delay = AudioSegment.silent(duration=int(audio_settings["dialogueDelaySec"] * 1000))
    full_dialogue = initial_delay + final_dialogue_track

    music_bed_trimmed = intro_bed[: len(full_dialogue)]
    dialogue_on_bed = (music_bed_trimmed - 6).overlay(full_dialogue)
    final_segment = dialogue_on_bed + ender_segment

    normalized_segment = normalize(final_segment)

    out_path = project_store.new_render_path(project_dir)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    normalized_segment.export(out_path, format="mp3")

    return out_path, synth_count
