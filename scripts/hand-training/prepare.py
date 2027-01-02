"""Local, versioned dataset. Every run creates a new database and preserves the split registry."""

from recheck import recheck
import collections as c
import csv
import hashlib
import itertools
import json
import re
import sqlite3
import struct
import sys
import unicodedata
from pathlib import Path

root, audit, raw, out = map(Path, sys.argv[1:])
out.mkdir(parents=True, exist_ok=True)


def table(path, delimiter="\t"):
    with path.open(encoding="utf-8-sig") as f:
        yield from csv.DictReader(f, delimiter=delimiter)


index = {r["Lesson"]: r for r in table(root / "Lessons/Lesson Index.tsv")}
reviews = {r["File"]: r for r in table(root / "Independent-Review/Lessons.csv", ",")}
flags = c.defaultdict(set)
for r in table(root / "Independent-Review/Passages.csv", ","):
    if r["Tick"]:
        flags[r["File"], int(r["Tick"])].add(r["Check"])
registry = out.parent / "splits.json"
frozen = json.loads(registry.read_text()) if registry.exists() else {}
aliases = out.parent / "compositions.json"
aliases = json.loads(aliases.read_text()) if aliases.exists() else {}
labels = out.parent / "reviewed.json"
manual = json.loads(labels.read_text()) if labels.exists() else {}
used = set()


def title(file):
    name = aliases.get(file, Path(file).stem)
    name = re.sub(r" - (Easy|Medium|Hard)$", "", name, flags=re.I)
    name = re.sub(r"^(\d+ - )?[^/]*? - ", "", name)
    name = re.split(
        r" - (?:first |second |third |fourth )?movement|, (?=Andante|Rondo|Tempo di|Allegro)",
        name,
        flags=re.I,
    )[0]
    name = re.sub(r"\bin\b", "", name, flags=re.I)
    name = re.sub(r"\s*\((theme|version.*|arr.*)\)", "", name, flags=re.I)
    return re.sub("[^a-z0-9]", "", unicodedata.normalize("NFKD", name).lower()) or file


parent = {}


def find(f):
    parent.setdefault(f, f)
    while parent[f] != f:
        parent[f] = parent[parent[f]]
        f = parent[f]
    return f


def union(a, b):
    a, b = find(a), find(b)
    parent[max(a, b)] = min(a, b)


def shingles(pitches, length):
    # Transposition and tempo independent. Compare all offsets, not just bar starts.
    steps = bytes(128 + b - a for a, b in zip(pitches, pitches[1:]))
    return [steps[i : i + length - 1] for i in range(len(pitches) - length + 1)]


pieces = {}
keys = {}
owners = c.defaultdict(list)
for line in raw.open():
    r = json.loads(line)
    f = r["file"]
    pitches = [n[3] for n in r["notes"]]
    grams = set(shingles(pitches, 20))
    pieces[f] = (len(pitches), grams)
    for token in [("title", title(f)), ("source", index[f]["Source"]), ("pitches", bytes(pitches))]:
        if token[1]:
            union(f, keys.setdefault(token, f))
    for g in grams:
        owners[g].append(f)
matches = c.Counter()
for group in owners.values():
    if len(group) <= 12:
        matches.update(itertools.combinations(group, 2))
for (a, b), count in matches.items():
    if count >= 3 and count >= 0.3 * min(len(pieces[a][1]), len(pieces[b][1])):
        union(a, b)
groups = c.defaultdict(list)
for f in pieces:
    groups[find(f)].append(f)
for group in groups.values():
    known = {frozen[f] for f in group if f in frozen}
    if len(known) > 1:
        raise ValueError(("Split conflict", group))
    value = int(hashlib.sha256(min(group).encode()).hexdigest()[:8], 16) % 100
    split = (
        next(iter(known))
        if known
        else ("train" if value < 76 else "validation" if value < 88 else "test")
    )
    assert split in ("train", "validation", "test")
    for f in group:
        frozen[f] = split
# Fill missing category coverage before the first training run only.
if not registry.exists():
    for category in sorted({index[f]["Category"] for f in pieces}):
        members = [f for f in pieces if index[f]["Category"] == category]
        for split in ["validation", "test"]:
            if not any(frozen[f] == split for f in members):
                available = [f for f in members if frozen[f] == "train" and len(groups[find(f)]) == 1]
                if available:
                    frozen[available[0]] = split


# Exclude entire training windows with shared motifs. Matching 12 consecutive
# intervals catches at least one half of a 26-note phrase with one edited pitch.
def masks():
    for line in raw.open():
        r = json.loads(line)
        yield r["file"], shingles([n[3] for n in r["notes"]], 13)


priority = {"train": 0, "validation": 1, "test": 2}
highest = {}
for f, motifs in masks():
    rank = priority[frozen[f]]
    for m in motifs:
        highest[m] = max(rank, highest.get(m, 0))
blocked = c.defaultdict(set)
for f, motifs in masks():
    for i, m in enumerate(motifs):
        if highest[m] > priority[frozen[f]]:
            blocked[f].update((i // 128, (i + 12) // 128))
dbpath = out / "training.sqlite"
dbpath.touch(exist_ok=False)
db = sqlite3.connect(dbpath)
db.executescript("""
CREATE TABLE lessons(file TEXT PRIMARY KEY, category, difficulty, source, sha256, candidate_sha256, composition, split, source_test, simple_test);
CREATE TABLE notes(song INTEGER, position INTEGER, ordinal INTEGER, seconds REAL, duration REAL, pitch INTEGER, velocity REAL, tick INTEGER, original, rules, model, score REAL, blind, candidate, target, quality, weight REAL, reason, reviewer, model_right REAL, features BLOB, PRIMARY KEY(song,position)) WITHOUT ROWID;
""")
byfile = itertools.groupby(table(audit / "notes.tsv"), lambda r: r["File"])
counts = c.Counter()
for line, (file, rows) in itertools.zip_longest(raw.open(), byfile):
    song = json.loads(line)
    assert file == song["file"]
    meta = index[file]
    review = reviews[file]
    split = frozen[file]
    key = db.execute(
        "insert into lessons values(?,?,?,?,?,?,?,?,?,?)",
        (
            file,
            meta["Category"],
            meta["Difficulty"],
            meta["Source"],
            song["hash"],
            song["proposed"],
            find(file),
            split,
            review["Source test"],
            review["Simple test"],
        ),
    ).lastrowid
    evidence = list(rows)
    notes = song["notes"]
    assert len(evidence) == len(notes)
    assert sorted(song["inventory"]) == sorted(
        [[t, d, k, v, evidence[i]["Candidate"]] for i, t, d, k, v, *_ in notes]
    ), file
    corrected = recheck(notes, evidence)
    # Repeated local contours should keep the same split when used as labels.
    contours = shingles([n[3] for n in notes], 9)
    repeats = c.defaultdict(set)
    for pos, m in enumerate(contours):
        repeats[m].add(evidence[notes[pos + 4][0]]["Candidate"])
    batch = []
    for pos, (i, t, d, k, v, hand, tick, features) in enumerate(notes):
        e = evidence[i]
        assert (
            int(e["Ordinal"]) == i and abs(float(e["Seconds"]) - t) < 1e-6 and e["Original"] == hand
        ), file
        rule, model, blind, target = [e[x] for x in ("Rules", "Model", "Blind", "Candidate")]
        score = float(e["Model score"])
        warnings = set(flags[file, tick])
        if pos >= 4 and pos - 4 < len(contours) and len(repeats[contours[pos - 4]]) > 1:
            warnings.add("Contour conflict")
        identity = song["hash"] + ":" + str(i)
        reviewer = ""
        model_right = float(e["V4 right"] if "V4 right" in e else e["V3 right"])
        assert 0 <= model_right <= 1 and model == ("R" if model_right >= 0.5 else "L")
        if tick in corrected:
            # Retain old warnings for provenance. Physical eligibility now follows
            # the verified replacement and its held context, never a stale flag.
            warnings.add("Rechecked correction")
        if identity in manual:
            item = manual[identity]
            target, reviewer = item["hand"], item["reviewer"].strip()
            assert target in ("L", "R") and reviewer
            used.add(identity)
            quality, w = "reviewed", 1.0
        elif tick in corrected:
            quality, w = ("corrected" if target != hand else "rechecked"), 1.0
        elif warnings & {
            "Shared attack",
            "Overload",
            "Wide stretch",
            "Held key reused",
            "Duplicate attack",
            "Sustained reach",
        }:
            quality, w = "physical review", 0.0
        elif (
            "Contour conflict" in warnings
            or target != blind
            or target != model
            or target != rule
        ):
            quality, w = "ambiguous", 0.0
        elif target == rule and score >= 0.9 and not warnings:
            quality, w = "strong", 1.0
        elif target == rule or score >= 0.9:
            quality, w = "moderate", 0.35
        else:
            quality, w = "ambiguous", 0.0
        if pos // 128 in blocked[file]:
            warnings.add("Shared passage")
            w = 0.0
        counts[split, quality] += 1
        batch.append(
            (
                key,
                pos,
                i,
                t,
                d,
                k,
                v,
                tick,
                hand,
                rule,
                model,
                score,
                blind,
                e["Candidate"],
                target,
                quality,
                w,
                ", ".join(sorted(warnings)),
                reviewer,
                model_right,
                struct.pack("<16f", *features),
            )
        )
    db.executemany("insert into notes values(" + ",".join("?" * 21) + ")", batch)
assert used == set(manual), "Stale manual review"
db.commit()
print(
    db.execute(
        "select split,count(distinct file),count(*),sum(weight>0) from notes join lessons on lessons.rowid=song group by split"
    ).fetchall()
)
db.close()
tmp = registry.with_suffix(".new")
tmp.write_text(json.dumps(frozen, indent=2, sort_keys=True))
tmp.replace(registry)
