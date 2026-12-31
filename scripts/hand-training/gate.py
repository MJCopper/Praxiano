"""Read-only acceptance checks. A passing report never activates a model."""

import csv
import json
import sqlite3
import sys
from pathlib import Path

out = Path(sys.argv[1])
stats = json.loads((out / "summary.json").read_text())
test = stats["test"]
parity = json.loads((out / "parity.json").read_text())
checks = []


def check(name, value, threshold, minimum=True):
    ok = None if value is None else (value >= threshold if minimum else value <= threshold)
    checks.append(
        [
            name,
            value,
            ("≥ " if minimum else "≤ ") + str(threshold),
            "Missing" if ok is None else "Pass" if ok else "Fail",
        ]
    )


check("Strong label agreement (%)", test["new strong %"], 98)
for hand in ("L", "R"):
    check(hand + " eligible agreement (%)", test["new " + hand + " %"], 97)
check("Eligible chord agreement (%)", test["new chords %"], 95)
check("Eligible crossing agreement (%)", test["new crossed %"], 90)
check("Severe held-out positions", test["new severe"], 0, False)
check("Severe positions versus installed engine", test["new severe"], test["installed severe"], False)
check("Agreement on all candidate labels (%)", test["new all %"], test["installed all %"])
check("Severe positions versus raw candidate", test["new severe"], test["raw severe"], False)
check("Deployment prediction differences", parity["different"], 0, False)
check("Android device preparation time (ms)", None, 0, False)
# Group proposed changes at the same onset. Moving just part of a chord may
# break an otherwise viable split. These are suggestions, never applied here.
db = sqlite3.connect(out / "training.sqlite")
groups = db.execute("""select file,round(seconds,4),sum(candidate!=original),
sum(combined!=candidate),
sum(installed!=candidate),
group_concat(case when original!=candidate then ordinal end)
from notes n join lessons l on l.rowid=n.song join engine_results p using(song,position)
group by file,tick having sum(candidate!=original)>0 order by file,tick""").fetchall()
with (out / "chords.tsv").open("w", newline="") as w:
    writer = csv.writer(w, delimiter="\t")
    writer.writerow(
        [
            "File",
            "Seconds",
            "Moves",
            "New differences",
            "Installed differences",
            "Original ordinals",
            "Agreement",
        ]
    )
    for r in groups:
        writer.writerow([*r, "All readers" if r[3] == r[4] == 0 else "Disputed"])
with (out / "README.md").open("a") as report:
    print("\n## Promotion checks\n", file=report)
    print("|Check|Observed|Target|Status|\n|---|---:|---:|---|", file=report)
    for name, value, target, state in checks:
        if name.startswith("Android"):
            target = "Device test"
        print("|", name, "|", value if value != None else "—", "|", target, "|", state, "|", file=report)
    agreed = sum(r[3] == r[4] == 0 for r in groups)
    print(
        "\nThe installed and candidate engines support the complete proposed split at",
        agreed,
        "of",
        len(groups),
        "changed positions. See chords.tsv for the rest. Agreement includes related models and does not constitute expert review.",
        file=report,
    )
    print(
        "\nInference parity took %.1f ms per 1,000 notes on this host."
        % (parity["ms"] * 1000 / parity["notes"]),
        file=report,
    )
