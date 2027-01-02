"""Train only on training windows. Select the checkpoint by validation loss."""

import collections
import json
import math
import sqlite3
import sys
from pathlib import Path
import numpy as np
import torch
from score_review import training_labels, hand_weights
from torch import nn

out = Path(sys.argv[1])
seed = 7382
torch.manual_seed(seed)
torch.set_num_threads(2)
torch.use_deterministic_algorithms(True)
db = sqlite3.connect(out / "training.sqlite")
score_labels = training_labels(db)
(out / "score-training.json").write_text(json.dumps(
    [{"song": key, "ordinal": i, "hand": h} for (key, i), h in sorted(score_labels.items())]
))
width = 128
hidden = 24


class Reader(nn.Module):
    def __init__(self):
        super().__init__()
        self.gru = nn.GRU(16, hidden, batch_first=True, bidirectional=True)
        self.head = nn.Linear(hidden * 2, 1)

    def forward(self, x):
        return self.head(self.gru(x)[0]).squeeze(-1)


used = {}


def load(split):
    songs = list(
        db.execute("select rowid,category,difficulty from lessons where split=? order by file", (split,))
    )
    freq = collections.Counter((cat, diff) for _, cat, diff in songs)
    batches = []
    for key, cat, diff in songs:
        rows = db.execute(
            "select features,target,weight,original,candidate,ordinal,tick,pitch from notes where song=? order by position",
            (key,),
        ).fetchall()
        rows = hand_weights(rows, score_labels, key, split)
        balance = math.sqrt(500 / max(128, len(rows)) * 20 / freq[cat, diff]) if split == "train" else 1
        # Avoid shrinking the entire external catalogue as though it were one genre.
        if cat == "Pianog" and split == "train":
            balance = math.sqrt(500 / max(128, len(rows)))
        pitches = collections.defaultdict(list)
        for row in rows:
            pitches[row[6]].append(row[7])
        for start in range(0, len(rows), width):
            window = rows[start : start + width]
            if not any(row[2] for row in window):
                continue
            a = np.zeros((width, 18), np.float32)
            for i, (features, h, w, original, candidate, ordinal, tick, pitch) in enumerate(window):
                a[i, :16] = np.frombuffer(features, "<f4")
                a[i, 16] = int(h == "R")
                chord = pitches[tick]
                # Give rare, resolved wide chords a meaningful training signal.
                scale = 1
                if split == "train" and w:
                    if max(chord) - min(chord) > 15:
                        scale = 2
                    if candidate != original and h == candidate:
                        scale = 12
                        used[key, ordinal] = (h, w * balance * scale)
                a[i, 17] = w * balance * scale
            batches.append(a)
    return torch.from_numpy(np.stack(batches))


def loss(batch):
    logits = model(batch[:, :, :16])
    weights = batch[:, :, 17]
    errors = nn.functional.binary_cross_entropy_with_logits(logits, batch[:, :, 16], reduction="none")
    return (errors * weights).sum() / weights.sum()


train, val = load("train"), load("validation")
expected = set(
    db.execute("""select song,ordinal from notes join lessons on lessons.rowid=song
    where split='train' and weight>0 and target=candidate and original!=candidate""")
)
if set(used) != expected:
    raise ValueError("Corrected training examples missing from loss")
print("Training on", len(used), "verified moves", flush=True)
model = Reader()
optimizer = torch.optim.AdamW(model.parameters(), lr=0.008)
history = []
best = float("inf")
for epoch in range(18):
    model.train()
    for ix in torch.randperm(len(train)).split(128):
        optimizer.zero_grad()
        error = loss(train[ix])
        error.backward()
        nn.utils.clip_grad_norm_(model.parameters(), 1)
        optimizer.step()
    with torch.no_grad():
        model.eval()
        score = loss(val).item()
        history.append(score)
        if score < best:
            best = score
            selected = epoch
            state = {k: v.detach().clone() for k, v in model.state_dict().items()}
        print(epoch + 1, round(score, 6), flush=True)
        if epoch - selected >= 4:
            break
model.load_state_dict(state)
db.execute("create table trained_moves(song,ordinal,hand,loss_weight,primary key(song,ordinal))")
db.executemany(
    "insert into trained_moves values(?,?,?,?)", ((k, i, h, w) for (k, i), (h, w) in used.items())
)
db.commit()
torch.save(state, out / "weights.pt")
weights = {k: v.flatten().tolist() for k, v in state.items()}
export = {"name": "Praxiano GRU", "hidden": hidden, "window": width, "features": 16, "weights": weights}
(out / "model.json").write_text(json.dumps(export, separators=(",", ":")))
(out / "training.json").write_text(
    json.dumps(
        dict(
            correctedTrainingNotes=len(used),
            torch=torch.__version__,
            seed=seed,
            selectedEpoch=selected + 1,
            validationLoss=history,
        ),
        indent=2,
    )
)
# Independent PyTorch outputs for the deployment parity check.
with torch.no_grad(), (out / "probabilities.bin").open("wb") as dest:
    for (key,) in db.execute("select rowid from lessons order by rowid"):
        x = np.stack(
            [
                np.frombuffer(f, "<f4")
                for (f,) in db.execute(
                    "select features from notes where song=? order by position", (key,)
                )
            ]
        )
        block = np.zeros(((len(x) + width - 1) // width, width, 16), np.float32)
        block.reshape(-1, 16)[: len(x)] = x
        model(torch.from_numpy(block)).sigmoid().flatten()[: len(x)].numpy().astype("<f4").tofile(dest)
