"""Post-training audit. Never select weights or tune thresholds on this report."""

from score_review import benchmark, protected_onsets
import csv
import collections as c
import itertools
import json
import sqlite3
import sys
import hashlib
from pathlib import Path
from array import array

out = Path(sys.argv[1])
scores = array("f", (out / "probabilities.bin").read_bytes())
if sys.byteorder != "little":
    scores.byteswap()
decisions = (out / "decisions.bin").read_bytes()
assert len(decisions) == len(scores)
db = sqlite3.connect(out / "training.sqlite")
assert len(scores) == db.execute("select count(*) from notes").fetchone()[0]
assert json.loads((out / "parity.json").read_text())["different"] == 0
db.execute(
    "create table predictions(song integer, position integer, right_probability real, primary key(song,position)) without rowid"
)
db.execute("create table engine_results(song integer, position integer, installed text, combined text, primary key(song,position)) without rowid")
i = 0


def severe(group, field):
    keys = {"L": set(), "R": set()}
    for r in group:
        keys[r[field]].add(r["pitch"])
    return int(any(len(k) > 5 or (k and max(k) - min(k) > 15) for k in keys.values()))


def rate(ok, total):
    return round(100 * ok / total, 3) if total else None


def metrics(counts):
    result = dict(counts)
    for model in ["installed", "rules_only", "new", "raw"]:
        for label in ["strong", "L", "R", "eligible", "all", "chords", "crossed"]:
            result[model + " " + label + " %"] = rate(counts[model + " " + label], counts[label])
    return result


def save(name, results):
    with (out / name).open("w", newline="") as dest:
        writer = csv.DictWriter(
            dest, fieldnames=list(dict.fromkeys(k for row in results for k in row)), delimiter="\t"
        )
        writer.writeheader()
        writer.writerows(results)


summary = c.defaultdict(c.Counter)
evidence = protected_onsets(db)
pieces = []
db.row_factory = sqlite3.Row
with (out / "review.tsv").open("w", newline="") as dest:
    log = csv.writer(dest, delimiter="\t")
    log.writerow(
        [
            "File",
            "Seconds",
            "Ordinal",
            "Original",
            "Proposed",
            "Installed engine",
            "Raw candidate",
            "Rules",
            "Candidate engine",
            "New right score",
            "Quality",
            "Reason",
            "Review ID",
        ]
    )
    for lesson in db.execute("select rowid,* from lessons order by rowid"):
        song = lesson["rowid"]
        rows = [
            dict(r) for r in db.execute("select * from notes where song=? order by position", (song,))
        ]
        stats = c.Counter(pieces=1)
        db.executemany(
            "insert into predictions values(?,?,?)",
            ((song, j, float(scores[i + j])) for j in range(len(rows))),
        )
        db.executemany("insert into engine_results values(?,?,?,?)", (
            (song, j, "LR"[b & 1], "LR"[(b >> 1) & 1])
            for j, b in enumerate(decisions[i:i + len(rows)])
        ))
        for r in rows:
            p = scores[i]
            b = decisions[i]
            i += 1
            r["installed"] = "LR"[b & 1]
            r["new"] = "LR"[(b >> 1) & 1]
            r["rules_only"] = "LR"[(b >> 3) & 1]
            r["raw"] = "R" if p >= 0.5 else "L"
            groups = ["all"]
            if r["weight"]:
                groups.extend(["eligible", r["target"]])
                if r["quality"] == "strong":
                    groups.append("strong")
            for g in groups:
                stats[g] += 1
                for m in ["installed", "rules_only", "new", "raw"]:
                    stats[m + " " + g] += int(r[m] == r["target"])
            diff = r["installed"] != r["new"]
            stats["disagreements"] += diff
            moved = r["original"] != r["candidate"]
            stats["moves"] += moved
            stats["new supports move"] += moved and r["new"] == r["candidate"]
            if diff or moved or r["quality"] == "physical review" or r["new"] != r["target"]:
                log.writerow(
                    [
                        lesson["file"],
                        round(r["seconds"], 4),
                        r["ordinal"],
                        r["original"],
                        r["candidate"],
                        r["installed"],
                        r["raw"],
                        r["rules_only"],
                        r["new"],
                        round(float(p), 5),
                        r["quality"],
                        r["reason"],
                        lesson["sha256"] + ":" + str(r["ordinal"]),
                    ]
                )
        for _, items in itertools.groupby(rows, lambda r: r["tick"]):
            chord = list(items)
            for m in ["original", "candidate", "installed", "rules_only", "new", "raw"]:
                stats[m + " severe"] += severe(chord, m)
            if severe(chord, "candidate"):
                status, _ = evidence.get((song, chord[0]["tick"]), ("unverified", None))
                stats["score supported" if status == "score supported" else "needs review"] += 1
            if len(chord) < 2 or not all(n["weight"] for n in chord):
                continue
            crossed = max((n["pitch"] for n in chord if n["target"] == "L"), default=-1) > min(
                (n["pitch"] for n in chord if n["target"] == "R"), default=128
            )
            for label in ["chords", "crossed"] if crossed else ["chords"]:
                stats[label] += 1
                for m in ["installed", "rules_only", "new", "raw"]:
                    stats[m + " " + label] += int(all(n[m] == n["target"] for n in chord))
        pieces.append(dict(file=lesson["file"], split=lesson["split"], **metrics(stats)))
        for group in ("Overall", lesson["category"], "Difficulty " + lesson["difficulty"]):
            summary[lesson["split"], group].update(stats)
db.commit()
assert db.execute("pragma integrity_check").fetchone()[0] == "ok"
save("lessons.tsv", pieces)
save("benchmark.tsv", [dict(split=s, group=g, **metrics(c)) for (s, g), c in sorted(summary.items())])
test = metrics(summary["test", "Overall"])
allrows = sum((summary[s, "Overall"] for s in ("train", "validation", "test")), c.Counter())
print(test)
print(allrows["new severe"], allrows["disagreements"], allrows["new supports move"])
(out / "summary.json").write_text(
    json.dumps(
        {
            "model_sha256": hashlib.sha256((out / "model.json").read_bytes()).hexdigest(),
            "test": test,
            "library": metrics(allrows),
        },
        indent=2,
    )
)

# Edition agreement is reported separately and never selects a checkpoint.
benchmark(db, out)
