"""Long-lived Python worker: reads one JSON request per line on stdin,
writes one JSON response (or progress event) per line on stdout.

Request:  {"id": 1, "method": "synthesize_line", "params": {...}}
Response: {"id": 1, "result": {...}} | {"id": 1, "error": {"message": "..."}}
Progress: {"event": "progress", "method": "...", ...}   (no "id")

Owns in-memory project sessions (keyed by project directory) so that
unsaved edits (script text, seeds, speeds) are reflected in synthesis and
rendering even before the caller has written them to project.json via
save_project. Take/render audio files are always written to disk
immediately on generation, independent of the project's save state.
"""
import json
import sys
import traceback

# f5_tts (and other deps pulled in transitively) contain raw print() calls
# that bypass our show_info callback and would otherwise land on stdout and
# corrupt the JSON-IPC stream. Grab the real stdout for our own protocol
# writes now, then rebind sys.stdout to stderr for the rest of the process
# so any stray print() anywhere is harmless.
_real_stdout = sys.stdout
sys.stdout = sys.stderr

import audio_render
import project_store
import script_gen

_sessions = {}
_f5_model = None
_laugh_cycle = None


def get_f5_model():
    global _f5_model
    if _f5_model is None:
        import tts_engine
        _f5_model = tts_engine.F5TTS()
    return _f5_model


def get_laugh_cycle():
    global _laugh_cycle
    if _laugh_cycle is None:
        _laugh_cycle = audio_render.load_laugh_cycle()
    return _laugh_cycle


def _session(project_dir):
    if project_dir not in _sessions:
        raise KeyError(f"Project not open: {project_dir}")
    return _sessions[project_dir]


def handle_list_ollama_models(params):
    return {"models": script_gen.list_ollama_models()}


def handle_new_project(params):
    project_dir = params["dir"]
    title = params.get("title", "Untitled")
    project = project_store.create_project(project_dir, title)
    _sessions[project_dir] = project
    return project


def handle_open_project(params):
    project_dir = params["dir"]
    project = project_store.read_project(project_dir)
    _sessions[project_dir] = project
    return project


def handle_save_project(params):
    project_dir = params["dir"]
    project = _session(project_dir)
    project_store.write_project(project_dir, project)
    return {"savedAt": project["updatedAt"]}


def handle_get_project(params):
    return _session(params["dir"])


def handle_generate_script(params):
    project_dir = params["dir"]
    project = _session(project_dir)
    parsed = script_gen.generate_ai_script(params["model"], params.get("topic", ""))
    project_store.set_lines_from_parsed_script(project, parsed, project_dir)
    return project


def handle_edit_line(params):
    project_dir = params["dir"]
    project = _session(project_dir)
    line = project_store.edit_line(
        project, params["lineId"],
        text=params.get("text"), speaker=params.get("speaker"),
        seed=params.get("seed"), speed=params.get("speed"),
        nfe_step=params.get("nfeStep"), cfg_strength=params.get("cfgStrength"),
    )
    return line


def handle_synthesize_line(params):
    project_dir = params["dir"]
    project = _session(project_dir)
    f5_model = get_f5_model()
    line = audio_render.synthesize_line(f5_model, project_dir, project, params["lineId"])
    return line


def handle_render_project(params):
    project_dir = params["dir"]
    project = _session(project_dir)
    f5_model = get_f5_model()
    laugh_cycle = get_laugh_cycle()

    def on_synthesized(line_id):
        _emit({"event": "progress", "method": "render_project", "lineId": line_id})

    path, synth_count = audio_render.render_project(f5_model, project_dir, project, laugh_cycle, on_synthesized)
    return {"path": path, "linesSynthesized": synth_count}


def handle_transcribe_voice(params):
    f5_model = get_f5_model()
    ref_path = project_store.voice_file(params["character"])
    return {"transcript": audio_render.transcribe_voice(f5_model, ref_path)}


METHODS = {
    "list_ollama_models": handle_list_ollama_models,
    "new_project": handle_new_project,
    "open_project": handle_open_project,
    "save_project": handle_save_project,
    "get_project": handle_get_project,
    "generate_script": handle_generate_script,
    "edit_line": handle_edit_line,
    "synthesize_line": handle_synthesize_line,
    "render_project": handle_render_project,
    "transcribe_voice": handle_transcribe_voice,
}


def _emit(obj):
    _real_stdout.write(json.dumps(obj) + "\n")
    _real_stdout.flush()


def main():
    for raw_line in sys.stdin:
        raw_line = raw_line.strip()
        if not raw_line:
            continue
        try:
            request = json.loads(raw_line)
        except json.JSONDecodeError as e:
            _emit({"error": {"message": f"Invalid JSON: {e}"}})
            continue

        req_id = request.get("id")
        method = request.get("method")
        params = request.get("params", {})

        handler = METHODS.get(method)
        if handler is None:
            _emit({"id": req_id, "error": {"message": f"Unknown method: {method}"}})
            continue

        try:
            result = handler(params)
            _emit({"id": req_id, "result": result})
        except Exception as e:
            _emit({"id": req_id, "error": {"message": str(e), "trace": traceback.format_exc()}})


if __name__ == "__main__":
    main()
