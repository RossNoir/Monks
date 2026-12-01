"""Phase 1 verification driver for voicebox1/backend/worker.py.

Spawns the worker exactly like Electron's pythonWorker.ts will in Phase 2
(stdio, newline-delimited JSON) and drives it through: create project ->
generate script -> synthesize every line -> render -> edit one line ->
re-synthesize -> re-render (asserting untouched takes are reused) ->
reopen the project from disk and confirm state round-trips.

Usage:
    python cli_harness.py [--project-dir PATH] [--model MODEL] [--topic TOPIC]
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import time

BACKEND_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "backend")
WORKER_PATH = os.path.join(BACKEND_DIR, "worker.py")


class WorkerClient:
    def __init__(self):
        self.proc = subprocess.Popen(
            [sys.executable, WORKER_PATH],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=None,
            text=True, bufsize=1, cwd=BACKEND_DIR,
        )
        self._next_id = 1

    def call(self, method, params=None, timeout=1800):
        req_id = self._next_id
        self._next_id += 1
        request = {"id": req_id, "method": method, "params": params or {}}
        self.proc.stdin.write(json.dumps(request) + "\n")
        self.proc.stdin.flush()

        deadline = time.time() + timeout
        while time.time() < deadline:
            line = self.proc.stdout.readline()
            if not line:
                raise RuntimeError("Worker process closed stdout unexpectedly")
            line = line.strip()
            if not line:
                continue
            msg = json.loads(line)
            if msg.get("id") is None and msg.get("event"):
                print(f"  [progress] {msg}")
                continue
            if msg.get("id") == req_id:
                if "error" in msg:
                    raise RuntimeError(f"{method} failed: {msg['error']['message']}")
                return msg["result"]
        raise TimeoutError(f"{method} timed out after {timeout}s")

    def close(self):
        self.proc.stdin.close()
        self.proc.wait(timeout=10)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--project-dir", default=os.path.join(
        os.path.dirname(BACKEND_DIR), "projects", "harness_test.voicebox"))
    parser.add_argument("--model", default=None, help="Ollama model name; defaults to first available")
    parser.add_argument("--topic", default="Jerry can't find parking near Monk's")
    args = parser.parse_args()

    if os.path.exists(args.project_dir):
        shutil.rmtree(args.project_dir)

    client = WorkerClient()
    try:
        print("1. list_ollama_models")
        models = client.call("list_ollama_models")["models"]
        model = args.model or (models[0] if models else None)
        assert model, "No Ollama models available"
        print(f"   using model: {model}")

        print("2. new_project")
        project = client.call("new_project", {"dir": args.project_dir, "title": "Harness Test"})
        assert project["lines"] == []

        print("3. generate_script")
        project = client.call("generate_script", {"dir": args.project_dir, "model": model, "topic": args.topic})
        dialogue_lines = [l for l in project["lines"] if l["type"] == "dialogue"]
        assert dialogue_lines, "Script generation produced no dialogue lines"
        print(f"   {len(dialogue_lines)} dialogue lines, {len(project['lines']) - len(dialogue_lines)} laugh cues")

        print("4. synthesize_line for every dialogue line")
        for line in dialogue_lines:
            client.call("synthesize_line", {"dir": args.project_dir, "lineId": line["id"]})
            take_path = os.path.join(args.project_dir, "takes", f"{line['id']}.wav")
            assert os.path.exists(take_path), f"missing take file for {line['id']}"
            assert os.path.getsize(take_path) > 1000, f"suspiciously small take for {line['id']}"
        print("   all takes present")

        print("5. render_project (should synthesize 0 more lines, everything already fresh)")
        result = client.call("render_project", {"dir": args.project_dir})
        assert result["linesSynthesized"] == 0, f"expected 0 re-synths, got {result['linesSynthesized']}"
        first_render = result["path"]
        assert os.path.exists(first_render)
        print(f"   render -> {first_render}")

        print("6. edit + re-synthesize one line")
        target = dialogue_lines[0]
        take_path = os.path.join(args.project_dir, "takes", f"{target['id']}.wav")
        mtime_before = os.path.getmtime(take_path)
        client.call("edit_line", {"dir": args.project_dir, "lineId": target["id"],
                                   "text": target["text"] + " Believe me.", "seed": 42})
        client.call("synthesize_line", {"dir": args.project_dir, "lineId": target["id"]})
        mtime_after = os.path.getmtime(take_path)
        assert mtime_after > mtime_before, "edited line's take file did not change"

        other_mtimes_before = {
            l["id"]: os.path.getmtime(os.path.join(args.project_dir, "takes", f"{l['id']}.wav"))
            for l in dialogue_lines if l["id"] != target["id"]
        }

        print("7. render_project again (should synthesize 0 more; only the edited line was stale and is now fresh)")
        result = client.call("render_project", {"dir": args.project_dir})
        assert result["linesSynthesized"] == 0, f"expected 0 re-synths, got {result['linesSynthesized']}"
        second_render = result["path"]
        assert second_render != first_render

        for line_id, mtime_before in other_mtimes_before.items():
            mtime_now = os.path.getmtime(os.path.join(args.project_dir, "takes", f"{line_id}.wav"))
            assert mtime_now == mtime_before, f"untouched take {line_id} was regenerated"
        print("   untouched takes were reused; new render produced")

        print("8. save_project + reopen in a fresh worker process")
        client.call("save_project", {"dir": args.project_dir})
        client.close()

        client2 = WorkerClient()
        reopened = client2.call("open_project", {"dir": args.project_dir})
        reopened_target = next(l for l in reopened["lines"] if l["id"] == target["id"])
        assert reopened_target["text"] == target["text"] + " Believe me."
        assert reopened_target["seed"] == 42
        client2.close()
        print("   round-trip OK")

        print("\nALL CHECKS PASSED")
    finally:
        if client.proc.poll() is None:
            client.proc.terminate()


if __name__ == "__main__":
    main()
