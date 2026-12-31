"""Attach edition evidence to a staged database without rewriting any MIDI or model labels."""
import csv
import hashlib
import json
import sqlite3
import sys
from pathlib import Path


def classify(ref, digest, rows):
    if ref["sha256"] != digest:
        return "different edition"
    anchors = ref["notes"]
    ticks = {a["tick"] for a in anchors}
    identity = lambda n: (n["tick"], n["ordinal"], n["pitch"])
    expected = {identity(n): n for n in anchors}
    actual = {identity(n): n for n in rows if n["tick"] in ticks}
    if not anchors or len(expected) != len(anchors) or expected.keys() != actual.keys():
        raise ValueError("Incomplete or stale score alignment")
    if ref["tick"] not in ticks or not ref["url"].startswith("https://"):
        raise ValueError("Missing source or onset")
    for k, a in expected.items():
        if a["hand"] not in ("L", "R", None) or a["finger"] not in (None, 1, 2, 3, 4, 5):
            raise ValueError("Invalid score label")
        if a["hand"] and actual[k]["candidate"] != a["hand"]:
            return "hand conflict"
    if any(a["hand"] is None for a in anchors):
        return "check voices"
    if ref["technique"] not in ("roll", "bass-transfer"):
        raise ValueError("Unknown technique")
    return "score supported"


def attach(db, root, dest):
    source = root / "Score-Review/references.json"
    if not source.exists():
        return
    refs = json.loads(source.read_text())
    db.row_factory = sqlite3.Row
    db.execute("drop table if exists score_evidence")
    db.execute("""create table score_evidence(song integer, ordinal integer, onset integer, destination integer,
        status text, technique text, hand text, finger integer, source text,
        primary key(song,ordinal)) without rowid""")
    results = []
    for ref in refs:
        lesson = db.execute("select rowid,* from lessons where file=?", (ref["file"],)).fetchone()
        if not lesson:
            raise ValueError(ref["file"])
        key = lesson["rowid"]
        rows = list(db.execute("select * from notes where song=?", (key,)))
        status = classify(ref, lesson["candidate_sha256"], rows)
        results.append([ref["file"], ref["bar"], status, ref["technique"], ref["advice"], ref["url"]])
        if status == "different edition":
            continue
        for a in ref["notes"]:
            db.execute("insert into score_evidence values(?,?,?,?,?,?,?,?,?)",
                       (key, a["ordinal"], ref["tick"], ref["bar"], status, ref["technique"],
                        a["hand"], a["finger"], ref["url"]))
    with (dest / "score-review.tsv").open("w", newline="") as fh:
        writer = csv.writer(fh, delimiter="\t")
        writer.writerow(["Lesson", "Bar", "Assessment", "Technique", "Practice", "Edition"])
        writer.writerows(results)
    db.commit()


def benchmark(db, dest):
    if not db.execute("select 1 from sqlite_master where name='score_evidence'").fetchone():
        return
    compared = db.execute("select 1 from sqlite_master where name='engine_results'").fetchone()
    if compared:
        columns = ["Installed engine", "Candidate engine", "Raw candidate"]
        metrics = "sum(r.installed=e.hand),sum(r.combined=e.hand),sum((p.right_probability>=0.5)=(e.hand='R'))"
        joins = "join engine_results r using(song,position) join predictions p using(song,position)"
    else:
        columns = ["Rule assignment"]
        metrics = "sum(n.rules=e.hand)"
        joins = ""
    rows = db.execute(f"""select l.split,l.file,e.onset,e.technique,count(*),{metrics}
        from score_evidence e join notes n using(song,ordinal)
        join lessons l on l.rowid=n.song {joins}
        where e.status='score supported' group by e.song,e.onset order by l.file,e.onset""")
    with (dest / "score-benchmark.tsv").open("w", newline="") as fh:
        w = csv.writer(fh, delimiter="\t")
        w.writerow(["Split", "Lesson", "Tick", "Technique", "Notes", *columns])
        w.writerows(rows)


def protected_onsets(db):
    if not db.execute("select 1 from sqlite_master where name='score_evidence'").fetchone():
        return {}
    return {(key, tick): (status, technique) for key, tick, status, technique in db.execute("""
        select distinct song, tick, status, technique
        from score_evidence join notes using(song,ordinal)""")}


def training_labels(db):
    """Independent hand loss only. Never reinterpret the physical mask as playability."""
    if not db.execute("select 1 from sqlite_master where name='score_evidence'").fetchone():
        return {}
    return {(song, ordinal): hand for song, ordinal, hand in db.execute("""
        select e.song,e.ordinal,e.hand from score_evidence e
        join lessons l on l.rowid=e.song join notes n using(song,ordinal)
        where l.split='train' and e.status='score supported' and e.hand=n.candidate
        and n.target=n.candidate and n.weight=0 and coalesce(n.reviewer,'')=''
        and n.original=n.candidate""")}


def hand_weights(rows, labels, key, split):
    # A printed roll can identify a hand even when its static reach is impossible.
    if split != "train":
        return rows
    return [
        (features, h, 0.5 if w == 0 and labels.get((key, ordinal)) == h else w,
         original, candidate, ordinal, tick, pitch)
        for features, h, w, original, candidate, ordinal, tick, pitch in rows
    ]


def classical(root, stage):
    import subprocess
    data = subprocess.check_output(
        ["node", Path(__file__).with_name("classical.mjs"), root], text=True)
    db = sqlite3.connect(stage / "training.sqlite")
    evidence = {(f, sha, t): (status, technique, bar) for f, sha, t, status, technique, bar in db.execute("""
        select distinct file,candidate_sha256,onset,status,technique,destination
        from lessons join score_evidence on lessons.rowid=song""")}
    with (stage / "classical.tsv").open("w", newline="") as stream:
        writer = csv.writer(stream, delimiter="\t")
        writer.writerow(["Lesson", "Arrangement", "Wide or overloaded onsets",
                         "Score supported", "Needs review", "Passages"])
        for line in data.splitlines():
            item = json.loads(line)
            seen = {}
            supported = 0
            for event in item["checks"]:
                tick = event["tick"]
                if tick in seen:
                    continue
                status, technique, bar = evidence.get((item["file"], item["digest"], tick),
                                                  ("unverified", "", event["bar"]))
                supported += status == "score supported"
                early = f" (starts in bar {event['bar']})" if bar != event["bar"] else ""
                seen[tick] = f"Bar {bar}{early} {technique} {status}"
            writer.writerow([item["file"], "Simple" if item["simple"] else "Two hands",
                             len(seen), supported, len(seen)-supported, " | ".join(seen.values())])


if __name__ == "__main__":
    root, stage = map(Path, sys.argv[1:])
    db = sqlite3.connect(stage / "training.sqlite")
    for file, digest in db.execute("select file,candidate_sha256 from lessons"):
        if hashlib.sha256((root / "Lessons" / file).read_bytes()).hexdigest() != digest:
            raise ValueError(file)
    attach(db, root, stage)
    benchmark(db, stage)
    classical(root, stage)
