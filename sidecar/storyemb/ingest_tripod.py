"""
ingest_tripod.py — Feed all 99 TRIPOD movies into StoryEmb library.

Usage:
    python ingest_tripod.py --tripod-dir ../../data/TRIPOD --server http://localhost:8200

Reads: synopses (train + test CSVs), IMDb metadata, screenplay scene counts.
Embeds: multi-field text (TITLE + GENRES + KEYWORDS + SYNOPSIS).
"""

import argparse
import ast
import csv
import os
import re
import sys

import requests


def normalize_name(name: str) -> str:
    """Normalize movie name for fuzzy matching.
    Strips punctuation differences between folder names and CSV names:
    - '48 Hrs.' ↔ '48 Hrs'  (period)
    - ':' ↔ '_' or '-'       (colon variants)
    - '...' removed           (ellipsis)
    - '(film)' suffix removed
    """
    name = re.sub(r"_\d+$", "", name)  # strip annotator suffix
    name = name.split(" (")[0]          # strip "(film)" etc.
    name = name.replace("_", " ").replace("-", " ").replace(":", " ")
    name = name.replace(".", "").replace("…", "").replace("...", "")
    name = re.sub(r"\s+", " ", name).strip().lower()
    return name


def slugify(title: str) -> str:
    """die_hard from 'Die Hard'"""
    return re.sub(r"[^a-z0-9]+", "_", title.lower().split("(")[0].strip()).strip("_")


def parse_imdb_meta(meta_path: str) -> dict:
    """Parse tab-separated IMDb metadata file."""
    meta = {"year": 0, "imdb_score": 0.0, "genres": [], "keywords": []}
    if not os.path.exists(meta_path):
        return meta
    with open(meta_path, "r", errors="replace") as f:
        for line in f:
            line = line.strip()
            if not line or "\t" not in line:
                continue
            key, val = line.split("\t", 1)
            key = key.strip().lower()
            val = val.strip()
            if key == "year":
                meta["year"] = int(val) if val.isdigit() else 0
            elif key == "imdb score":
                try:
                    meta["imdb_score"] = float(val)
                except ValueError:
                    # Unparseable score (e.g. "N/A"): leave imdb_score at its default.
                    continue
            elif key == "genre":
                meta["genres"].append(val)
            elif key == "keyword":
                meta["keywords"].append(val)
    return meta


def count_scenes(script_path: str) -> int:
    """Count INT./EXT. scene headers in a screenplay."""
    if not os.path.exists(script_path):
        return 0
    with open(script_path, "r", errors="replace") as f:
        text = f.read()
    return len(re.findall(r"(?:INT\.|EXT\.)", text, re.IGNORECASE))


def parse_tp_field(field: str) -> list:
    """Parse turning point field: '[9, 10]' or '9' → [9, 10]."""
    field = field.strip()
    if not field:
        return []
    try:
        val = ast.literal_eval(field)
        if isinstance(val, list):
            return [int(x) for x in val]
        return [int(val)]
    except Exception:
        return []


def load_synopses(synopses_dir: str) -> dict:
    """Load all synopsis CSVs.
    Returns two dicts:
    - exact: {raw_csv_name: data}  (for exact lookup)
    - normalized: {normalized_name: data}  (for fuzzy lookup)
    """
    exact = {}
    normalized = {}
    for fname in ["TRIPOD_synopses_train.csv", "TRIPOD_synopses_test.csv"]:
        path = os.path.join(synopses_dir, fname)
        if not os.path.exists(path):
            continue
        with open(path, "r", errors="replace") as f:
            reader = csv.DictReader(f)
            for row in reader:
                raw_name = row["movie_name"]
                # Strip suffix like "_1", "_2" (multiple annotators)
                base_name = re.sub(r"_\d+$", "", raw_name)
                norm = normalize_name(raw_name)
                if norm in normalized:
                    continue  # keep first annotation
                synopsis = row.get("synopsis_raw", "") or row.get("synopsis_segmented", "")
                tps = []
                for tp_col in ["tp1", "tp2", "tp3", "tp4", "tp5"]:
                    tp_val = parse_tp_field(row.get(tp_col, ""))
                    tps.append(tp_val[0] if tp_val else -1)  # first index per TP
                data = {
                    "synopsis": synopsis.strip(),
                    "turning_points": [t for t in tps if t >= 0],
                }
                exact[base_name] = data
                normalized[norm] = data
    return exact, normalized


def load_screenplay_tps(synopses_dir: str) -> dict:
    """Load screenplay turning point annotations (15 movies)."""
    tps = {}
    path = os.path.join(synopses_dir, "TRIPOD_screenplays_test.csv")
    if not os.path.exists(path):
        return tps
    with open(path, "r", errors="replace") as f:
        reader = csv.DictReader(f)
        for row in reader:
            movie = row["movie_name"]
            scene_tps = []
            for tp_col in ["tp1", "tp2", "tp3", "tp4", "tp5"]:
                tp_val = parse_tp_field(row.get(tp_col, ""))
                scene_tps.append(tp_val[0] if tp_val else -1)
            tps[movie] = [t for t in scene_tps if t >= 0]
    return tps


def main():
    parser = argparse.ArgumentParser(description="Ingest TRIPOD into StoryEmb library")
    parser.add_argument(
        "--tripod-dir",
        required=True,
        help="Path to TRIPOD repo root",
    )
    parser.add_argument(
        "--server",
        default="http://localhost:8200",
        help="StoryEmb server URL",
    )
    args = parser.parse_args()

    screenplays_dir = os.path.join(args.tripod_dir, "Screenplays_and_imdb_meta")
    synopses_dir = os.path.join(args.tripod_dir, "Synopses_and_annotations")

    # Validate paths
    if not os.path.isdir(screenplays_dir):
        print(f"ERROR: Screenplays dir not found: {screenplays_dir}")
        sys.exit(1)
    if not os.path.isdir(synopses_dir):
        print(f"ERROR: Synopses dir not found: {synopses_dir}")
        sys.exit(1)

    # Check server health
    try:
        health = requests.get(f"{args.server}/health", timeout=5).json()
        print(f"Server: {health['status']}, model: {health['model']}, dim: {health['embedding_dim']}")
        print(f"Library: {health.get('library_count', 0)} existing entries")
    except Exception as e:
        print(f"ERROR: Cannot reach StoryEmb server at {args.server}: {e}")
        sys.exit(1)

    # Load all data sources
    synopses_exact, synopses_norm = load_synopses(synopses_dir)
    screenplay_tps = load_screenplay_tps(synopses_dir)
    print(f"Loaded {len(synopses_norm)} synopses, {len(screenplay_tps)} screenplay TP annotations")

    # Build documents for each movie folder
    movie_folders = sorted(os.listdir(screenplays_dir))
    documents = []

    for movie in movie_folders:
        movie_dir = os.path.join(screenplays_dir, movie)
        if not os.path.isdir(movie_dir):
            continue

        meta_path = os.path.join(movie_dir, f"{movie}_imdb_meta.txt")
        script_path = os.path.join(movie_dir, f"{movie}_script.txt")

        meta = parse_imdb_meta(meta_path)
        total_scenes = count_scenes(script_path)

        # Find synopsis: exact → stripped suffix → fuzzy normalized
        synopsis_data = synopses_exact.get(movie, {})
        if not synopsis_data:
            alt = movie.split(" (")[0]
            synopsis_data = synopses_exact.get(alt, {})
        if not synopsis_data:
            norm_key = normalize_name(movie)
            synopsis_data = synopses_norm.get(norm_key, {})

        synopsis_text = synopsis_data.get("synopsis", "")

        # Turning points: prefer screenplay annotations (scene-level), fall back to synopsis
        turning_points = screenplay_tps.get(movie, synopsis_data.get("turning_points", []))

        doc_id = slugify(movie)
        clean_title = movie.split(" (")[0]

        doc = {
            "id": doc_id,
            "title": clean_title,
            "text": synopsis_text,
            "year": meta["year"],
            "imdb_score": meta["imdb_score"],
            "genres": meta["genres"],
            "keywords": meta["keywords"][:15],  # cap keywords to avoid noise
            "turning_points": turning_points,
            "total_scenes": total_scenes,
        }
        documents.append(doc)

    print(f"\nPrepared {len(documents)} documents for ingestion")
    print(f"{'─' * 60}")

    # Ingest one by one (safer, shows progress)
    ingested = 0
    skipped = 0
    failed = 0
    no_synopsis = 0

    for i, doc in enumerate(documents):
        if not doc["text"]:
            no_synopsis += 1
            print(f"[{i + 1}/{len(documents)}] ⚠ {doc['title']} — no synopsis found")
            continue

        try:
            r = requests.post(f"{args.server}/library/ingest", json=doc, timeout=120)
            r.raise_for_status()
            result = r.json()
            if result.get("status") == "ok":
                ingested += 1
                print(f"[{i + 1}/{len(documents)}] ✓ {doc['title']} ({doc['year']}) — {doc['total_scenes']} scenes")
            elif result.get("status") == "skipped":
                skipped += 1
                print(f"[{i + 1}/{len(documents)}] — {doc['title']} (already exists)")
            else:
                failed += 1
                print(f"[{i + 1}/{len(documents)}] ✗ {doc['title']}: {result}")
        except Exception as e:
            failed += 1
            print(f"[{i + 1}/{len(documents)}] ✗ {doc['title']}: {e}")

    print(f"\n{'═' * 60}")
    print(f"Done: {ingested} ingested, {skipped} skipped, {failed} failed, {no_synopsis} no synopsis")

    # Verify
    try:
        stats = requests.get(f"{args.server}/library/stats").json()
        print(f"Library total: {stats['count']} entries, dim={stats['embedding_dim']}")
    except Exception as e:
        print(f"Could not fetch stats: {e}")


if __name__ == "__main__":
    main()
