"""Check the exported splits again, including every attack during a moved hold."""

from collections import defaultdict


def safe(active, rows):
    keys = {"L": [], "R": []}
    for i, _, _, pitch, *_ in active:
        keys[rows[i]["Candidate"]].append(pitch)
    left, right = keys["L"], keys["R"]
    return all(
        len(part) <= 5 and len(set(part)) == len(part) and (not part or max(part) - min(part) <= 12)
        for part in keys.values()
    ) and (not left or not right or max(left) < min(right))


def recheck(notes, rows):
    groups = defaultdict(list)
    moved = set()
    for n in notes:
        i, _, _, _, _, original, tick, _ = n
        groups[tick].append(n)
        if rows[i]["Candidate"] != original:
            moved.add(tick)
    if not moved:
        return moved
    held = []
    for tick, group in sorted(groups.items()):
        now = group[0][1]
        held = [n for n in held if n[1] + n[2] > now + 0.09]
        active = held + group
        if tick in moved:
            before = {h: {n[3] for n in group if n[5] == h} for h in ("L", "R")}
            if not any(len(p) > 5 or (p and max(p) - min(p) > 15) for p in before.values()):
                raise ValueError("No severe problem at corrected tick")
            for n in group:
                e = rows[n[0]]
                target = e["Candidate"]
                if (
                    target != e["Model"]
                    or target != e["Blind"]
                    or target != e["Rules"]
                ):
                    raise ValueError("Disputed correction")
                if (
                    n[5] != target
                    and float(e["Model score"]) < 0.8
                ):
                    raise ValueError("Weak correction")
        if any(n[6] in moved and rows[n[0]]["Candidate"] != n[5] for n in active) and not safe(
            active, rows
        ):
            raise ValueError(f"Unplayable corrected passage at {tick}")
        held = active
    return moved
