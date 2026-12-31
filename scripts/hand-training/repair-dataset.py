"""Build a new training snapshot. Preserve provenance and never change old model runs."""

import csv
import sys
import hashlib
import sqlite3
import json
import shutil
from collections import Counter, defaultdict
from pathlib import Path

root, out = map(Path, sys.argv[1:])
v2 = out / "current"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path, sep="\t"):
    with path.open(encoding="utf-8-sig") as stream:
        return list(csv.DictReader(stream, delimiter=sep))


def flags(path):
    return {
        (r["File"], r["Tick"], r["Check"], r["Hand"])
        for r in read(path / "Independent-Review/Passages.csv", ",")
    }


old, new = flags(root), flags(out)
print("Added", Counter(k[2] for k in new - old))
print("Resolved", Counter(k[2] for k in old - new))

severe = lambda flags: {(f, int(t)) for f, t, k, h in flags if k in ("Overload", "Wide stretch")}
before, after = severe(old), severe(new)
assert after < before
checks = read(out / "positions.tsv")
changed = json.loads((out / "changes.json").read_text())
routed = json.loads((out / "routed.json").read_text())
assert set(routed) == set(changed)
backup = out / "Before"
backup.mkdir()
index = "Lesson Index.tsv"
shutil.copyfile(root / "Lessons" / index, backup / index)
items = read(backup / index)
assert set(routed) <= {r["Lesson"] for r in items}
for r in items:
    f = r["Lesson"]
    if f in routed:
        dest = backup / f
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(root / "Lessons" / f, dest)
        assert digest(dest) == changed[f]["hash"]
        r["Left hand notes"] = routed[f]["left"]
        r["Right hand notes"] = routed[f]["right"]
with (out / "Corrected" / index).open("w", encoding="utf-8-sig", newline="") as stream:
    writer = csv.DictWriter(stream, fieldnames=items[0], delimiter="\t", lineterminator="\n")
    writer.writeheader()
    writer.writerows(items)
shutil.copyfile(v2 / "training.sqlite", out / "training.sqlite")
db = sqlite3.connect(out / "training.sqlite")
db.row_factory = sqlite3.Row
db.executescript("""alter table predictions rename to v2_predictions;
alter table trained_moves rename to v2_trained_moves;
create table repair_log(file,tick,decision,primary key(file,tick));
alter table notes add column v2_target;
update notes set v2_target=target;
""")
cases = {(r["File"], int(r["Tick"])): r["Decision"] for r in checks}
assert before == {k for k, v in cases.items() if v not in ("Phrase continuity", "Accompaniment")}
assert after == {
    k
    for k, v in cases.items()
    if v
    not in (
        "Rechecked",
        "Redistributed",
        "Phrase continuity",
        "Phrase split",
        "Pedal split",
        "Accompaniment",
    )
}
db.executemany("insert into repair_log values(?,?,?)", [(k[0], k[1], v) for k, v in cases.items()])
for f, t, k, h in new - old:
    if k == "Large reach":
        continue
    assert k in ("Sustained reach", "Offset crossing") and cases.get((f, int(t))) in (
        "Pedal split",
        "Accompaniment",
    ), (f, t, k, h)
warnings = defaultdict(set)
for f, t, k, h in new:
    if t:
        warnings[f, int(t)].add(k)
positions = {
    (r["File"], r["Tick"]): r["Bar"] for r in read(root / "Independent-Review/Passages.csv", ",")
}
for r in checks:
    r["Bar"] = positions.get((r["File"], r["Tick"]), "")
for name, rows in [
    ("positions", checks),
    ("remaining", [r for r in checks if (r["File"], int(r["Tick"])) in after]),
]:
    with (out / (name + ".tsv")).open("w", newline="") as stream:
        w = csv.DictWriter(stream, fieldnames=checks[0], delimiter="\t")
        w.writeheader()
        w.writerows(rows)
for lesson in db.execute("select rowid,* from lessons"):
    f, key = lesson["file"], lesson["rowid"]
    assert digest(root / "Lessons" / f) == lesson["sha256"]
    if f in routed:
        assert routed[f]["hash"] == digest(out / "Corrected" / f)
        db.execute("update lessons set candidate_sha256=? where rowid=?", (routed[f]["hash"], key))
    else:
        assert lesson["candidate_sha256"] == lesson["sha256"]
    for (file, tick), status in cases.items():
        if file != f:
            continue
        group = list(
            db.execute(
                "select * from notes where song=? and tick=?",
                (key, tick),
            )
        )
        assert group
        proposed = [
            changed.get(f, {}).get("moves", {}).get(str(n["ordinal"]), n["original"]) for n in group
        ]
        uncertain = bool(
            warnings[f, tick]
            & {
                "Large reach",
                "Shared attack",
                "Sustained reach",
                "Held key reused",
                "Fast jump",
                "Duplicate attack",
            }
        )
        for n, h in zip(group, proposed):
            assert not n["reviewer"] or n["target"] == h
            reason = set(warnings[f, tick])
            if "Shared passage" in n["reason"]:
                reason.add("Shared passage")
            if (f, tick) in after or uncertain:
                quality, w = "physical review", 0.0
            elif h != n["model"] or h != n["blind"]:
                quality, w = "ambiguous", 0.0
            else:
                quality = "corrected" if h != n["original"] else "rechecked"
                w = 1.0 if n["rules"] == h and n["score"] >= 0.9 else 0.35
            if "Shared passage" in reason:
                w = 0.0
            db.execute(
                "update notes set candidate=?,target=?,quality=?,weight=?,reason=? where song=? and position=?",
                (h, h, quality, w, ", ".join(sorted(reason | {status})), key, n["position"]),
            )
# Independently recalculate every physical target using grouped SQL.
bad = list(
    db.execute("""select file,tick,max(w) from (
select file,tick,target,max(weight) w from notes join lessons l on l.rowid=song
group by song,tick,target having count(distinct pitch)>5 or max(pitch)-min(pitch)>15)
group by file,tick""")
)
assert {(r[0], r[1]) for r in bad} == after
assert all(not r[2] for r in bad)
for f, t in after:
    assert (
        db.execute(
            "select sum(weight) from notes join lessons l on l.rowid=song where file=? and tick=?",
            (f, t),
        ).fetchone()[0]
        == 0
    )
rows = list(
    db.execute(
        """select file,split,tick,ordinal,original,target,quality,weight from notes join lessons l on l.rowid=song where original!=target order by file,tick,ordinal"""
    )
)
assert len(rows) == sum(len(x["moves"]) for x in changed.values())
with (out / "labels.tsv").open("w", newline="") as stream:
    w = csv.writer(stream, delimiter="\t")
    w.writerow(rows[0].keys())
    w.writerows(rows)
db.commit()
assert db.execute("pragma integrity_check").fetchone()[0] == "ok"
db.close()
with (out / "README.md").open("w") as report:
    print("# Physical hand corrections\n", file=report)
    print(
        f"{len(routed)} corrected lessons, {len(rows)} reassigned notes. Severe positions decreased from {len(before)} to {len(after)}. The unresolved attacks receive zero loss weight. See remaining.tsv for bars, times and reasons. The corrections are automated and unverified by a pianist.\n",
        file=report,
    )
    print("|Split|Changed assignments|Positive weight|\n|---|---:|---:|", file=report)
    for split in ("train", "validation", "test"):
        part = [r for r in rows if r["split"] == split]
        print("|", split, "|", len(part), "|", sum(r["weight"] > 0 for r in part), "|", file=report)
    print(
        "\nOnly train rows enter the training loss. Weights for validation and test are for scoring. No model was retrained. Use training.sqlite as a fresh training input. The original ordinal and sha256 refer to the baseline. candidate_sha256 identifies the revised MIDI. Keep Before for rollback. The v2 snapshot remains unchanged.",
        file=report,
    )
