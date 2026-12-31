"""Publish verified candidate copies and a concise, reproducible run summary."""

import csv
import hashlib
import json
import shutil
import sqlite3
import sys
from pathlib import Path

root, audit, out = map(Path, sys.argv[1:])


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


summary = json.loads((out / "summary.json").read_text())
test = summary["test"]
library = summary["library"]
db = sqlite3.connect(out / "training.sqlite")
assert digest(out / "model.json") == summary["model_sha256"]
assert not db.execute(
    "select composition from lessons group by composition having count(distinct split)>1"
).fetchone()
totals = list(
    db.execute(
        "select split,count(distinct file),count(*),sum(weight>0) from notes join lessons on lessons.rowid=song group by split"
    )
)
assert {r[0] for r in totals} == {"train", "validation", "test"}
items = list(db.execute("select file,sha256,candidate_sha256 from lessons"))
assert len(items) == library["pieces"]
with (out / "corrections.tsv").open("w", newline="") as dest:
    writer = csv.writer(dest, delimiter="\t")
    writer.writerow(
        [
            "File",
            "Original hash",
            "Candidate hash",
            "Moved notes",
            "New reader agrees",
            "Original severe",
            "Remaining severe",
        ]
    )
    with (out / "lessons.tsv").open() as src:
        results = {r["file"]: r for r in csv.DictReader(src, delimiter="\t")}
    for file, before, after in items:
        repaired = (audit / "routed.json").is_file()
        assert digest(root / "Lessons" / file) == (after if repaired else before), file
        if before == after:
            continue
        # Repaired lessons already live in Lessons and were verified above.
        # Only an unapplied proposal needs a separate MIDI file.
        if not repaired:
            source = audit / "Candidates" / file
            assert digest(source) == after, file
            target = out / "Candidates" / file
            target.parent.mkdir(parents=True, exist_ok=True)
            assert not target.exists()
            shutil.copyfile(source, target)
            assert digest(target) == after
        r = results[file]
        writer.writerow(
            [
                file,
                before,
                after,
                r["moves"],
                r["new supports move"],
                r["original severe"],
                r["candidate severe"],
            ]
        )
shutil.copyfile(out.parent / "splits.json", out / "splits.json")
with (out / "README.md").open("w") as report:
    print("# Praxiano hand reader\n", file=report)
    print(
        "The new network is advisory. The combined engine and its components are evaluated against generated labels. Agreement cannot establish pianist accuracy. Both earlier readers helped select eligible labels. Their agreement on those labels is biased by construction.\n",
        file=report,
    )
    print("|Split|Lessons|Notes|Eligible notes|\n|---|---:|---:|---:|", file=report)
    for row in totals:
        print("|", "|".join(map(str, row)), "|", file=report)
    print("\n## Held-out lessons\n", file=report)
    for k in [
        "new strong %",
        "new eligible %",
        "new L %",
        "new R %",
        "new chords %",
        "new crossed %",
        "new all %",
        "installed all %",
        "raw all %",
        "raw severe",
        "installed severe",
        "new severe",
        "rules_only severe",
    ]:
        print("-", k, "—", test[k] if test[k] != None else "insufficient coverage", file=report)
    print("\n## Lesson copies\n", file=report)
    print(
        "The physical checks found",
        library["original severe"],
        "severe positions in the originals and",
        library["candidate severe"],
        "in the proposed library. A severe position has more than five simultaneous keys or a span above 15 semitones in one hand.",
        file=report,
    )
    print(
        "The new reader supports",
        library["new supports move"],
        "of",
        library["moves"],
        "proposed moves. Only unapplied changes need separate candidate copies. These remain unverified by a pianist.",
        file=report,
    )
    print(
        "\nOpen corrections.tsv for the proposed changes and review.tsv for individual disagreements. Benchmark results by genre and difficulty are in benchmark.tsv. The training database and weights stay local. Only the exported model is needed at runtime.",
        file=report,
    )
print("Verified", len(items), "original checksums")

with (out / "training-moves.tsv").open("w") as f:
    w = csv.writer(f, delimiter="\t")
    w.writerow(["File", "Split", "Tick", "Ordinal", "Original", "Corrected", "Effective loss weight"])
    rows = db.execute("""select file,split,tick,n.ordinal,original,candidate,loss_weight
       from notes n join lessons l on l.rowid=n.song left join trained_moves t using(song,ordinal)
       where original!=candidate order by file,tick,n.ordinal""").fetchall()
    w.writerows(rows)
    trained = sum(bool(r[-1]) for r in rows)
    assert trained == db.execute("select count(*) from trained_moves").fetchone()[0]
    assert all(r[1] == "train" or not r[-1] for r in rows)
with (out / "README.md").open("a") as f:
    print(
        f"\n{trained} corrected assignments entered the training loss. See training-moves.tsv for every decision. Blank weights indicate held-out or excluded notes.",
        file=f,
    )
