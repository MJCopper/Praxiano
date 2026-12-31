"""Stage an immutable repaired dataset and confirm it matches the active lessons."""

from score_review import attach
import hashlib
import json
import sqlite3
import sys
import shutil
from pathlib import Path

root, audit, out, raw = map(Path, sys.argv[1:])
out.mkdir(exist_ok=False)
shutil.copyfile(audit / "training.sqlite", out / "training.sqlite")
db = sqlite3.connect(out / "training.sqlite")
registry = json.loads((out.parent / "splits.json").read_text())
assert db.execute("pragma integrity_check").fetchone()[0] == "ok"
with raw.open("x") as dest:
    for key, file, sha, split in db.execute(
        "select rowid,file,candidate_sha256,split from lessons order by rowid"
    ):
        assert registry[file] == split
        assert hashlib.sha256((root / "Lessons" / file).read_bytes()).hexdigest() == sha, file
        notes = db.execute(
            "select ordinal,seconds,duration,pitch from notes where song=? order by position", (key,)
        ).fetchall()
        print(json.dumps({"notes": notes}, separators=(",", ":")), file=dest)
assert not db.execute("""select 1 from notes group by song,tick,target having
    (count(distinct pitch)>5 or max(pitch)-min(pitch)>15) and max(weight)>0""").fetchone()
attach(db, root, out)
print("Repaired training set verified")
