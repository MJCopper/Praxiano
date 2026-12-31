"""Safely switch the lesson files between the reviewed snapshot and its backup."""

import hashlib
import json
import os
import sqlite3
import sys
import tempfile
import shutil
from pathlib import Path

root = Path("release/MIDI")
repair = root / "Hand-Training/musical-repair"
active = root / "Lessons"
assert sys.argv[1:] in (["apply"], ["restore"], ["upgrade"])
forward = sys.argv[1] != "restore"
old, new = ("Before", "Corrected") if forward else ("Corrected", "Before")


def previous(file):
    earlier = root / "Hand-Training/physical-repair/Corrected" / file
    if sys.argv[1] == "upgrade" and earlier.exists():
        return earlier
    return repair / old / file


def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()


def install(source, dest):
    with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as f:
        tmp = Path(f.name)
    try:
        shutil.copyfile(source, tmp)
        os.chmod(tmp, dest.stat().st_mode & 0o777)
        if digest(tmp) != digest(source):
            raise ValueError("Copy did not verify")
        os.replace(tmp, dest)
    finally:
        tmp.unlink(missing_ok=True)


db = sqlite3.connect("file:" + str(repair / "training.sqlite") + "?mode=ro", uri=True)
files = []
for file, before, after in db.execute("select file,sha256,candidate_sha256 from lessons"):
    if before == after:
        assert digest(active / file) == before, file
        continue
    assert digest(repair / "Before" / file) == before and digest(repair / "Corrected" / file) == after
    files.append(file)
files.append("Lesson Index.tsv")
assert set(files[:-1]) == set(json.loads((repair / "routed.json").read_text()))
for file in files:
    assert digest(active / file) == digest(previous(file)), file
done = []
try:
    for file in files:
        if digest(active / file) != digest(previous(file)):
            raise ValueError("File changed during installation")
        install(repair / new / file, active / file)
        done.append(file)
    for file in files:
        if digest(active / file) != digest(repair / new / file):
            raise ValueError("Output mismatch")
except BaseException:
    for file in reversed(done):
        install(previous(file), active / file)
    raise
print(new, len(files) - 1, "files and index verified")
