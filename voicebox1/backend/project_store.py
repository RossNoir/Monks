"""Project persistence: project.json read/write, take/render paths, staleness tracking.

A project is a folder:
    <dir>/project.json
    <dir>/takes/line_XXXX.wav
    <dir>/renders/render_<ts>.mp3
"""
import json
import os
import time

REPO_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
VOICES_DIR = os.path.join(REPO_ROOT, "Voices")
LAUGHS_DIR = os.path.join(REPO_ROOT, "laughs")
DEFAULT_INTRO_FILE = os.path.join(REPO_ROOT, "intro bed.wav")
DEFAULT_ENDER_FILE = os.path.join(REPO_ROOT, "ender2.wav")

CHARACTERS = ["JERRY", "GEORGE", "ELAINE", "KRAMER"]

DEFAULT_CHARACTER_SETTINGS = {
    "JERRY": {"speed": 0.8, "seed": 1367480622},
    "GEORGE": {"speed": 0.9, "seed": 907921044},
    "ELAINE": {"speed": 0.9, "seed": 1011302649},
    "KRAMER": {"speed": 0.9, "seed": 1462993541},
}


def voice_file(character):
    return os.path.join(VOICES_DIR, f"{character.lower()}.wav")


def default_characters():
    chars = {}
    for name in CHARACTERS:
        base = DEFAULT_CHARACTER_SETTINGS[name]
        chars[name] = {
            "refAudio": voice_file(name),
            "refText": "",
            "speed": base["speed"],
            "seed": base["seed"],
        }
    return chars


def default_audio_settings():
    return {
        "introFile": DEFAULT_INTRO_FILE,
        "enderFile": DEFAULT_ENDER_FILE,
        "dialogueDelaySec": 4.2,
        "nfeStep": 64,
        "cfgStrength": 2.8,
    }


PROJECT_FILE = "project.json"
TAKES_DIR = "takes"
RENDERS_DIR = "renders"


def project_json_path(project_dir):
    return os.path.join(project_dir, PROJECT_FILE)


def takes_dir(project_dir):
    return os.path.join(project_dir, TAKES_DIR)


def renders_dir(project_dir):
    return os.path.join(project_dir, RENDERS_DIR)


def take_path(project_dir, line_id):
    return os.path.join(takes_dir(project_dir), f"{line_id}.wav")


def new_render_path(project_dir):
    return os.path.join(renders_dir(project_dir), f"render_{int(time.time())}.mp3")


def create_project(project_dir, title):
    os.makedirs(project_dir, exist_ok=True)
    os.makedirs(takes_dir(project_dir), exist_ok=True)
    os.makedirs(renders_dir(project_dir), exist_ok=True)

    now = time.time()
    project = {
        "version": 1,
        "title": title,
        "createdAt": now,
        "updatedAt": now,
        "characters": default_characters(),
        "audioSettings": default_audio_settings(),
        "lines": [],
    }
    write_project(project_dir, project)
    return project


def read_project(project_dir):
    with open(project_json_path(project_dir), "r", encoding="utf-8") as f:
        return json.load(f)


def write_project(project_dir, project):
    os.makedirs(project_dir, exist_ok=True)
    project["updatedAt"] = time.time()
    with open(project_json_path(project_dir), "w", encoding="utf-8") as f:
        json.dump(project, f, indent=2)


def set_lines_from_parsed_script(project, parsed_script, project_dir):
    """Replace project['lines'] with fresh line records built from parsed
    script events (see script_gen.parse_script_lines). No take files exist
    yet for the new lines, so every dialogue line starts stale."""
    lines = []
    for i, item in enumerate(parsed_script):
        line_id = f"line_{i + 1:04d}"
        if item["type"] == "laugh":
            lines.append({"id": line_id, "type": "laugh"})
            continue

        speaker = item["speaker"]
        char_defaults = project["characters"].get(speaker, {})
        audio_settings = project["audioSettings"]
        lines.append({
            "id": line_id,
            "type": "dialogue",
            "speaker": speaker,
            "text": item["line"],
            "seed": char_defaults.get("seed"),
            "speed": char_defaults.get("speed"),
            "nfeStep": audio_settings.get("nfeStep"),
            "cfgStrength": audio_settings.get("cfgStrength"),
            "takeFile": None,
            "takeUpdatedAt": None,
            "editedAt": time.time(),
        })
    project["lines"] = lines
    return project


def find_line(project, line_id):
    for line in project["lines"]:
        if line["id"] == line_id:
            return line
    raise KeyError(f"No line with id {line_id}")


def edit_line(project, line_id, text=None, speaker=None, seed=None, speed=None,
              nfe_step=None, cfg_strength=None):
    line = find_line(project, line_id)
    if line["type"] != "dialogue":
        raise ValueError(f"Line {line_id} is not a dialogue line")

    if text is not None:
        line["text"] = text
    if speaker is not None:
        line["speaker"] = speaker
    if seed is not None:
        line["seed"] = seed
    if speed is not None:
        line["speed"] = speed
    if nfe_step is not None:
        line["nfeStep"] = nfe_step
    if cfg_strength is not None:
        line["cfgStrength"] = cfg_strength
    line["editedAt"] = time.time()
    return line


def mark_take_rendered(project_dir, line):
    line["takeFile"] = os.path.relpath(take_path(project_dir, line["id"]), project_dir)
    line["takeUpdatedAt"] = time.time()


def line_is_stale(line):
    if line["type"] != "dialogue":
        return False
    if not line.get("takeFile"):
        return True
    return line.get("takeUpdatedAt") is None or line.get("editedAt", 0) > line["takeUpdatedAt"]
