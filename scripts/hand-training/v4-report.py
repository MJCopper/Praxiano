"""Store a readable report next to the candidate, including its exact split registry."""
import json, sqlite3, sys
from pathlib import Path

out = Path(sys.argv[1])
db = sqlite3.connect(out/'training.sqlite')
report = json.loads((out/'comparison.json').read_text())
training = json.loads((out/'training.json').read_text())
assert report['parity']['different']==0
for field in ['composition','sha256']:
    if db.execute(f"""select {field} from lessons where category='Pianog'
                  group by {field} having count(distinct split)>1""").fetchone():
        raise ValueError('Overlapping Pianog splits')
splits = dict(db.execute('select file,split from lessons order by file'))
(out/'splits.json').write_text(json.dumps(splits,indent=2))
with (out/'README.md').open('w') as f:
    print(f"""# Praxiano V4 private experiment

This candidate stays outside the app and public releases. V3 remains the baseline.
Training started from random weights with seed {training['seed']}. Validation selected epoch {training['selectedEpoch']}.
The model predicts hands. Printed finger numbers only affect training weight.

## Additional scores

| Set | Scores | Attacks | Eligible | Printed and eligible |
| --- | ---: | ---: | ---: | ---: |""",file=f)
    for row in db.execute("""select split,count(distinct notes.song),count(*),sum(weight>0),
      sum(weight>0 and finger is not null) from lessons l join notes on l.rowid=notes.song
      left join printed p on p.song=+notes.song and p.ordinal=+notes.ordinal where category='Pianog' group by split"""):
        print('|',' | '.join(map(str,row)),'|',file=f)
    print("""
New staff labels have base weight 1.10, rising to 1.75 on notes with a single printed finger.
The usual full-weight V3 label has base weight 1. Song length and chord balancing also apply.
Crossed, duplicated, overloaded or very wide simultaneous attacks receive zero weight.
The confidence check covers attacks only. Held notes and cross-staff notation can still cause ambiguity.

## Held-out agreement

| Set | Scores | Notes | V3 NN | V4 NN | V3 engine | V4 engine |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |""",file=f)
    for key,m in report['cohorts'].items():
        values = [f"{100*m[k]/m['notes']:.3f}%" for k in ['v3','v4','engine3','engine4']]
        print('|',key,'|',m['songs'],'|',m['notes'],'|',' | '.join(values),'|',file=f)
    print("""
Pianog uses staff 1 as right and staff 2 as left. Printed and eligible are subsets of Pianog.
Lessons uses V3 test labels with positive weight. Neither source is pianist-verified ground truth.
Splits preserve V3 membership and group new scores by normalized title. Alternate names or translations
can hide overlap. The engine comparison combines the same physical rules with each model.
Run bash scripts/hand-training/v4.sh with NumPy and CPU PyTorch in a fresh output location.
""",file=f)

# Compare runs only when source membership, splits and V3 baseline match.
previous = Path('release/MIDI/Hand-Training/v4')
if (previous/'comparison.json').exists() and previous.resolve() != out.resolve():
    baseline = json.loads((previous/'comparison.json').read_text())
    old = sqlite3.connect((previous/'training.sqlite').resolve().as_uri()+'?mode=ro', uri=True)
    query = 'select file,sha256,split from lessons order by file'
    comparable = list(old.execute(query)) == list(db.execute(query))
    old.close()
    with (out/'README.md').open('a') as f:
        print('\n## Change from the first V4 run\n',file=f)
        if comparable and all(
            all(row[k] == baseline['cohorts'][name][k] for k in ('notes','songs','v3','engine3'))
            for name,row in report['cohorts'].items()
        ):
            print('Positive values indicate more notes agreeing with the reference.\n',file=f)
            print('| Set | Neural network | Complete engine |',file=f)
            print('| --- | ---: | ---: |',file=f)
            for name,row in report['cohorts'].items():
                before = baseline['cohorts'][name]
                print(f"| {name} | {row['v4']-before['v4']:+d} | {row['engine4']-before['engine4']:+d} |",file=f)
        else:
            print('The inputs or reference results changed. A direct comparison is unavailable.',file=f)
