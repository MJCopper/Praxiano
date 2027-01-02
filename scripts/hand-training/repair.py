"""Repair exact-onset overloads and spans, without moving pitches or shortening notes."""

from collections import defaultdict, Counter
from pathlib import Path
import csv
import itertools
import json
import sqlite3
import sys


def grip(notes, hands):
    keys = [{n["pitch"] for n in notes if hands[n["ordinal"]] == side} for side in "LR"]
    span = [max(k) - min(k) if k else 0 for k in keys]
    excess = sum(max(0, len(k) - 5) for k in keys)
    reach = sum(max(0, d - 15) for d in span)
    crossing = max(0, max(keys[0], default=-1) - min(keys[1], default=128))
    return excess, reach, crossing, max(span)


def severe(g):
    return bool(g[0] or g[1])


def solve(rows, file, protected=None):
    protected = protected or {}
    groups = [list(c) for _, c in itertools.groupby(rows, key=lambda n: n["tick"])]
    orig = {n["ordinal"]: n["original"] for n in rows}
    assigned = {n["ordinal"]: n["candidate"] for n in rows}
    overlap = set()
    latest = {}
    for n in rows:
        p = latest.get(n["pitch"])
        if p and p["seconds"] + p["duration"] > n["seconds"] + 1e-6:
            overlap.update((p["ordinal"], n["ordinal"]))
            if p["seconds"] + p["duration"] > n["seconds"] + n["duration"]:
                continue
        latest[n["pitch"]] = n
    active = []
    windows = []
    affected = defaultdict(list)
    for j, g in enumerate(groups):
        active = [n for n in active if n["seconds"] + n["duration"] > g[0]["seconds"] + 0.09] + g
        windows.append(active)
        for n in active:
            affected[n["ordinal"]].append(j)
    result = []
    for i, g in enumerate(groups):
        if not severe(grip(g, orig)):
            continue
        if g[0]["tick"] in protected:
            result.append((g, " ".join(protected[g[0]["tick"]])))
            continue
        ids = [n["ordinal"] for n in g]
        nearby = [
            groups[j]
            for j in (i - 1, i + 1)
            if 0 <= j < len(groups) and abs(groups[j][0]["seconds"] - g[0]["seconds"]) < 0.8
        ]
        if not severe(grip(g, assigned)):
            result.append((g, "Rechecked"))
            continue
        if any(
            n["reviewer"] or "Duplicate attack" in n["reason"] or "Shared attack" in n["reason"]
            for n in g
        ):
            result.append((g, "Protected voice"))
            continue
        base = {j: grip(windows[j], assigned) for idx in ids for j in affected[idx]}
        options = []
        reason = "No playable split"
        for split in range(1, len(g)):
            sides = "L" * split + "R" * (len(g) - split)
            candidate = dict(zip(ids, sides))
            shape = grip(g, candidate)
            if severe(shape) or shape[2]:
                continue
            if any(k in overlap and candidate[k] != orig[k] for k in ids):
                reason = "Overlapping voice"
                continue
            reason = "Held-note conflict"
            # Each proposed change must have support from the deployed model
            # or the context reader. Physical feasibility still takes priority.
            if any(h not in (n["model"], n["blind"]) for n, h in zip(g, sides)):
                continue
            prev = [assigned[k] for k in ids]
            assigned.update(candidate)
            hold_cost = 0
            for j, old in base.items():
                new = grip(windows[j], assigned)
                if any(x > y for x, y in zip(new[:3], old[:3])):
                    break
                hold_cost += max(0, new[3] - 12)
            else:
                cost = hold_cost + 2 * max(0, shape[3] - 12) ** 2
                for n, h in zip(g, sides):
                    cost += (
                        6 * n["score"] * (n["model"] != h)
                        + 3 * (n["blind"] != h)
                        + 2 * (n["rules"] != h)
                    )
                    cost += 0.5 * (n["original"] != h)
                leaps = 0
                for near in nearby:
                    for side in "LR":
                        k = [n["pitch"] for n in g if assigned[n["ordinal"]] == side]
                        other = [n["pitch"] for n in near if assigned[n["ordinal"]] == side]
                        if not other:
                            continue
                        delta = abs(max(k) + min(k) - max(other) - min(other)) / 2
                        cost += 0.25 * delta
                        if abs(near[0]["seconds"] - g[0]["seconds"]) < 0.14 and delta > 12:
                            leaps += 1
                options.append((cost + leaps * 25, sides))
            assigned.update(zip(ids, prev))
        if not options:
            result.append((g, reason))
        else:
            options.sort()
            assigned.update(zip(ids, options[0][1]))
            result.append((g, "Redistributed"))

    # A redistributed melody note may leave the next single note stranded
    # in the bass hand. Follow only short steps supported by all three readers.
    def jumps(hands):
        last = {}
        for j, g in enumerate(groups):
            for h in "LR":
                pitches = [n["pitch"] for n in g if hands[n["ordinal"]] == h]
                if not pitches:
                    continue
                if h in last:
                    k, prior = last[h]
                    if (
                        g[0]["seconds"] - groups[k][0]["seconds"] < 0.15
                        and max(min(pitches) - max(prior), min(prior) - max(pitches)) > 12
                    ):
                        yield k, j, h
                last[h] = (j, pitches)

    existing = set(jumps(orig))
    while True:
        added = set(jumps(assigned)) - existing
        if not added:
            break
        for a, b, h in sorted(added):
            for j in (a, b):
                if groups[j][0]["tick"] in protected or len(groups[j]) != 1:
                    continue
                n = groups[j][0]
                k = n["ordinal"]
                side = n["model"]
                if k in overlap or n["reviewer"] or side == assigned[k] or n["blind"] != side:
                    continue
                if n["rules"] != side or n["score"] < 0.8:
                    continue
                other = groups[b if j == a else a]
                if not any(
                    assigned[o["ordinal"]] == side and abs(o["pitch"] - n["pitch"]) <= 3 for o in other
                ):
                    continue
                assigned[k] = side
                if any(
                    severe(grip(windows[w], assigned)) or grip(windows[w], assigned)[2]
                    for w in affected[k]
                ):
                    assigned[k] = h
                    continue
                result.append((groups[j], "Phrase continuity"))
                break
            else:
                continue
            break
        else:
            raise ValueError("Cannot resolve new fast leap")
    for w in windows:
        old = grip(w, orig)
        new = grip(w, assigned)
        if any(x > y for x, y in zip(new[:3], old[:3])):
            raise ValueError("Introduced a hold conflict")
    # Editorial decisions for these exact v2 arrangements only. The router
    # checks source hashes before writing. Keep long bass tails intact.
    selected = {}
    if "Wedding Day at Troldhaugen" in file:
        # The upper chord repeats an octave higher. Pedal carries the bass.
        selected = {t: (3, 7, "Pedal split") for t in (68736, 70272, 71808, 217728, 219264, 220800)}
    if "Gnossienne No. 1" in file:
        # A low bass followed by two left-hand chords under the melody.
        for first in (41088, 50304, 96384, 105600):
            for step in (-1, 0, 1, 2):
                selected[first + 768 * step] = (
                    3,
                    3 if step == 2 else 4,
                    "Pedal split" if step in (0, 1) else "Accompaniment",
                )
    if "Moonlight Sonata - First movement" in file:
        # Keep the arpeggiated line together over the sustained left octave.
        selected[33792] = (3, 4, "Phrase split")
        for t in (33920, 34048, 34176, 34304):
            selected[t] = (0, 1, "Phrase continuity")
    # Historical phrase edits are indivisible. If the current reader disagrees,
    # keep the ordinary solver result instead of replaying a stale correction.
    if selected.keys() & protected.keys():
        return assigned, result
    for g in groups:
        if g[0]["tick"] not in selected:
            continue
        left, count, _ = selected[g[0]["tick"]]
        if len(g) != count:
            return assigned, result
        for j, n in enumerate(g):
            hand = "L" if j < left else "R"
            if assigned[n["ordinal"]] != hand and (
                n["reviewer"] or n["ordinal"] in overlap or n["blind"] != hand
            ):
                return assigned, result
    if selected:
        result = [(g, status) for g, status in result if g[0]["tick"] not in selected]
        for g in groups:
            t = g[0]["tick"]
            if t not in selected:
                continue
            left, count, status = selected.pop(t)
            assert len(g) == count
            for j, n in enumerate(g):
                k = n["ordinal"]
                h = "L" if j < left else "R"
                if assigned[k] != h:
                    assert not n["reviewer"] and k not in overlap
                    assert n["blind"] == h
                    assigned[k] = h
            assert grip(g, assigned) == (0, 0, 0, grip(g, assigned)[3]) and grip(g, assigned)[3] <= 12
            result.append((g, status))
        assert not selected
        assert not set(jumps(assigned)) - existing
    return assigned, result


def prepare(v2, out):
    out.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect("file:" + str(v2 / "training.sqlite") + "?mode=ro", uri=True)
    db.row_factory = sqlite3.Row
    from score_review import protected_onsets
    evidence = protected_onsets(db)
    changes = {}
    report = []
    for lesson in db.execute("select rowid,* from lessons"):
        key = lesson["rowid"]
        if not db.execute(
            "select 1 from notes where song=? and (reason like '%Overload%' or reason like '%Wide stretch%') limit 1",
            (key,),
        ).fetchone():
            continue
        notes = list(
            db.execute(
                "select * from notes where song=? order by position",
                (key,),
            )
        )
        protected = {t: v for (song, t), v in evidence.items() if song == key}
        hands, checks = solve(notes, lesson["file"], protected)
        moves = {
            n["ordinal"]: hands[n["ordinal"]] for n in notes if hands[n["ordinal"]] != n["original"]
        }
        if moves:
            changes[lesson["file"]] = {"hash": lesson["sha256"], "moves": moves}
        for g, status in checks:
            old = {n["ordinal"]: n["original"] for n in g}
            shape = grip(g, hands)
            report.append(
                [
                    lesson["file"],
                    lesson["split"],
                    g[0]["tick"],
                    round(g[0]["seconds"], 4),
                    status,
                    grip(g, old)[3],
                    shape[3],
                    sum(hands[k] != h for k, h in old.items()),
                    sum(n["model"] != hands[n["ordinal"]] for n in g),
                ]
            )
    (out / "changes.json").write_text(json.dumps(changes, indent=2))
    with (out / "positions.tsv").open("w") as stream:
        w = csv.writer(stream, delimiter="\t")
        w.writerow(
            [
                "File",
                "Split",
                "Tick",
                "Seconds",
                "Decision",
                "Original span",
                "New span",
                "Moved",
                "Model disagreements",
            ]
        )
        w.writerows(report)
    print(Counter(row[4] for row in report), sum(row[7] for row in report))


if __name__ == "__main__":
    prepare(*map(Path, sys.argv[1:]))
