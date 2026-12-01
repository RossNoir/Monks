"""Ollama script generation + dialogue parsing, extracted from
skit_creator9i.py's generate_ai_script/_parse_script_lines with no Qt
dependency."""
import json
import os
import re

import ollama
import requests

CHARACTERS = ["JERRY", "GEORGE", "ELAINE", "KRAMER"]

_HERE = os.path.dirname(os.path.abspath(__file__))
PROMPT_CONFIG_FILE = os.path.join(_HERE, "prompt_config.json")


def load_skit_prompt():
    with open(PROMPT_CONFIG_FILE, "r", encoding="utf-8") as f:
        config = json.load(f)
    return config["seinfeld_skit_prompt"]


def list_ollama_models():
    response = requests.get("http://127.0.0.1:11434/api/tags", timeout=10)
    response.raise_for_status()
    return [model["name"] for model in response.json()["models"]]


def parse_script_lines(lines):
    parsed_script = []
    for line in lines:
        line = line.strip()
        if not line:
            continue

        parts = re.split(r"(\[LAUGH\])", line, flags=re.IGNORECASE)

        current_speaker = None
        dialogue_match = re.match(r"^(" + "|".join(CHARACTERS) + r"):\s*(.*)", parts[0])
        if dialogue_match:
            current_speaker = dialogue_match.group(1)
            parts[0] = dialogue_match.group(2)

        for part in parts:
            part = part.strip()
            if not part:
                continue

            if part.upper() == "[LAUGH]":
                parsed_script.append({"type": "laugh"})
            elif current_speaker:
                text_to_speak = re.sub(r"\s*\([^)]*\)\s*", " ", part).strip()
                if text_to_speak:
                    parsed_script.append({
                        "type": "dialogue",
                        "speaker": current_speaker,
                        "line": text_to_speak,
                    })

    return parsed_script


def parse_raw_script(raw_text):
    return parse_script_lines(raw_text.split("\n"))


def generate_ai_script(model, topic=""):
    base_prompt = load_skit_prompt()
    final_prompt = base_prompt
    if topic:
        final_prompt += (
            "\n\nIMPORTANT ADDITIONAL CONTEXT: The dialogue MUST revolve around the "
            f"following topic, website, or idea provided by the user:\n{topic}"
        )

    response = ollama.chat(model=model, messages=[{"role": "user", "content": final_prompt}])
    full_script = response["message"]["content"].strip()
    return parse_script_lines(full_script.split("\n"))
