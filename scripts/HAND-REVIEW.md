# Checking lesson hands

Run from the project root with Node 22.15 or newer. Keep MIDI, pianist annotations and reports in the local release folder.

## Preparing lessons

Run `npm run hands:lessons` after creating or revising lessons. An optional pair of arguments selects the input folder and a separate output parent folder. The default reads release/MIDI/Lessons and creates a dated run under release/MIDI/Hand-Benchmark. Only use finished runs containing engine.txt.

* Read README.md first. lessons.tsv lists original checksums and counts per piece. notes.tsv compares each assignment in original track order. Use the file and time to locate a disagreement.
* Candidates contains only changed copies. These are unverified proposals. Compare them to the originals before importing. Keep originals to undo a change. No script promotes candidates.
* A severe position means more than five distinct simultaneous keys in one hand or a span above 15 semitones. Rolled chords and separately written voices can trigger this check. Zero severe positions cannot certify musical accuracy.
* The offline search keeps up to 12 possible paths. It sees pitch, onset and duration at original pitch. The export pass restricts changes to severe chords, checks sustained keys, excludes protected notes and exercises, and checks MIDI events after routing. It does not use the controller range.
* In the app, Hand Review uses a four-path search in the background. Reanalyse starts from the blind result and protects manual assignments, explicit fingering, overlaps and exercises. Smart still favours the original. File and preview choices may therefore differ from the blind result. Predictions use the existing versioned SQLite cache.
* The model consumes rule features. Agreement describes related signals. The score is internal and has no guaranteed probability interpretation.

## Benchmarking against pianists

Use independently annotated material with permission for the intended analysis. Existing authorisation to test a model does not establish permission to tune it. Keep generated lesson tracks out of the reference manifest. Check composition IDs against the model's training and prior evaluation catalogues. Reserve genuinely new compositions for final testing.

Supply a local JSON array with one entry per pianist and composition. Example of the format using synthetic data only

```json
[
  {
    "composition": "example-001",
    "pianist": "anonymous-A",
    "style": "exercise",
    "source": "synthetic example",
    "permission": "fixture only",
    "split": "development",
    "notes": [
      {"time": 0, "duration": 0.3, "midi": 45, "hand": "L", "finger": 5}
    ]
  }
]
```

Use seconds and original MIDI numbers. Finger is optional. For authorised PIG text replace notes with a pig field containing a path relative to the manifest. The importer expects eight columns with a signed strike finger and optional underscore substitution. Unsupported records stop the run. Permission is documented by the provider of the manifest and cannot be verified automatically.

Include development, validation and test splits. Give all interpretations and arrangements of one composition the same ID and split. Use distinct anonymous pianist IDs. Identical pitch sequences across splits are rejected. Different timings can be evaluated individually. Consensus is calculated only for matching note inventories with identical timing.

Run `npm run hands:references -- release/MIDI/references.json release/MIDI/results.json` with a new output filename. Development statistics propose movement, reach and repetition weights. Validation chooses among those and the defaults by severe positions then mean accuracy per composition. Only then are the chosen settings scored against the test set. The report compares rules, model, combined prediction and wider search. Chords and crossings require an exact match across the onset. Missing samples produce null. Results for evidence groups are empirical agreement rates on that sample.

Inspect coverage, pianist disagreement, styles and regressions before considering any weight change. Candidate weights are never installed automatically. Once a test set has influenced tuning, reserve a fresh test set. Run `npm run test:hands` for synthetic checks that require no external data.

## Testing only with PIG

For an authorised local dataset run `npm run --silent hands:validate-pig -- release/MIDI/PIG`. Point the command at the extracted annotation directory containing files named like 001-1_fingering.txt. Check the reported coverage against the dataset version. This command uses fixed settings for both search widths and prints aggregate results only. It bypasses development statistics and weight selection. Since earlier versions were evaluated against PIG, use it as a regression benchmark.

## Praxiano v4

V4 is the only neural hand reader in the application. It reads note times, lengths and pitches. The decoder weighs its predictions against the rules, the movement between chords, repeated shapes, held pitches and physical reach. Hand Review displays the raw v4 vote, the rule and the combined result. Original keeps the assigned hands. Smart proposes conservative repairs for severe problems. Reanalyse uses the combined reader with manual and fingering protections. Prescan and import share the same versioned reader.

Run `node --import ./scripts/ts-esbuild-hooks.mjs scripts/hand-training/engine-benchmark.mjs` to reproduce the tuning sample. Pass the path to a fresh manifest as the last argument for a separate check. The v3 calibration used external-v2.json. The subsequent classical sample is saved under Hand-Training/engine-v3. Staff labels are imperfect evidence. Never interpret agreement as expert certification.

## Repeating the training run

Keep the original lesson archive, the independent review, the completed hands benchmark, and the split registry. Use a local Python environment with NumPy and CPU PyTorch. Version 1 used Python 3.14, NumPy 2.4.6 and PyTorch 2.16.0+cpu. From the project root run the following on Linux, substituting the completed audit directory and a fresh output name.

```bash
npm run hands:train -- release/MIDI/Hand-Benchmark/2026-12-31T22-06-27.033Z trial-03
```

The input audit must match the current original files. Regenerate the independent review and run `npm run hands:lessons` first if the library has changed. The pipeline checks original hashes, note order and proposed note inventories. It never installs new weights. Local outputs go to release/MIDI/Hand-Training. Copies of musical files, training data and reports remain outside Git.

* **README.md** lists acceptance checks. The original model helped select training labels, so agreement on eligible labels favours it by construction. Compare unconditional results and physical checks too.
* **chords.tsv** lists proposed changes by onset. **review.tsv** gives each disagreement a review ID. **Candidates** contains the separate proposals from the earlier physical review. A proposal can still be disputed.
* **training.sqlite** records original pitches, seconds, ticks, velocity, candidate hands, sources, reviewer, warnings, alternative predictions, training weights and features. A missing reviewer means the label was generated. **weights.pt** is the trained PyTorch state. **model.json** is the portable version. **parity.json** compares every note against TypeScript.
* **benchmark.tsv** reports raw reader agreement on eligible and all assignments by partition, difficulty and category. The all-note comparison includes uncertain generated targets. The chord metric requires all notes to match. An empty field has no denominator. Only the test partition estimates agreement on held-out compositions. Historical exposure of the original network to these compositions is unknown.

For corrections create reviewed.json in release/MIDI/Hand-Training, keyed by the exact Review ID. Each value needs a hand of L or R and a nonempty reviewer identifier. Only enter real decisions. These labels supersede generated labels for scoring or training in their assigned split. They leave the MIDI untouched. Remove stale IDs if a file changes. To group different titles for a single composition use compositions.json in the same folder mapping relative file names to a shared title. Versions include a snapshot of splits.json. Keep it frozen. Conflicting prior assignments stop the run.

### V4 correction audit

Use a fresh lesson audit with the V4 right column. The raw v4 prediction, hand rules and combined reading must agree on the entire proposed chord. Require at least 0.8 model confidence on moved notes and check reach while notes are held. Only the rules and physical decoder provide additional checks. A second opinion from an older neural network is no longer required.

The trainer records the ordinal, new hand and effective loss weight for every accepted training correction in trained_moves. It fails if this set is empty or differs from the expected set. The corrected notes get a 12× multiplier and other eligible notes in chords wider than 15 semitones get 2×. Validation and test corrections never receive training weights. See training-moves.tsv. Run `python3 -B scripts/hand-training/test_recheck.py` for the focused regression tests.

### External comparison

The external-v2.json filename identifies a frozen MIDI sample. It contains file paths and checksums, not neural weights. Compare the installed reader with a candidate using the candidate run directory. Keep historical reports unchanged.

```bash
npm run hands:external -- select release/MIDI/Hand-Training/new-sample.json
npm run hands:external -- score release/MIDI/Hand-Training/external-v2.json release/MIDI/Hand-Training/trial-repaired
```

Scoring writes comparison.md, external.json and external.tsv inside the selected run. Only two-track piano files with explicit left and right names qualify. The selector screens source paths, hashes, titles and 13-note interval patterns. Read results as source-track agreement. Files can have intentional crossings, merged voices or incorrect hand labels. Historical training exposure of the original reader cannot be ruled out.

### Training inputs

The model starts from random weights and reads 128-note windows in both directions. It uses relative pitch, register, timing, durations, chord position, held notes and local context. A sequence is sorted by onset, pitch and duration before extracting features. Track, channel, original assignments and other networks' predictions are excluded from inputs. Category, difficulty and song length affect the training balance. Strong labels receive weight 1, moderate labels 0.35, and disputed assignments and unresolved physical warnings receive zero. Similarity checks group matching titles, sources and substantially shared melodic sequences. Windows containing a matching 13-note interval pattern across partitions are excluded on the lower-priority side. Substantially rewritten arrangements still need manual composition IDs.

The validation split chooses an epoch. Freeze it before reviewing test results. Do not repeatedly tune against test errors and call them unseen. Keep a fresh independent collection for subsequent release decisions. To update the deployed reader after review, install the evaluated model.json as src/practice/lessonWeights.json, update the model hash prefix in handReaderVersion, rerun parity and hand tests, and check import time on devices.

## Current training data

Use `release/MIDI/Hand-Training/lesson-review` as the prepared input. Its database records the revised labels, features and hashes for the live lesson library. Repaired runs verify these files in place. Keep the split registry, score references and external sample manifests with this dataset.

```bash
npm run hands:train -- release/MIDI/Hand-Training/lesson-review trial-repaired
```

The v3 folder retains the archived model and run data for rollback. The engine-v3 folder contains its historical evaluation. Earlier repair snapshots and rollback files have been retired. The old edition and restore scripts require those historical inputs.

## Historical score checks

Run `bash scripts/hand-training/review-scores.sh` to check the current classical library against the local edition register in `release/MIDI/Score-Review/references.json`. The optional arguments are the MIDI root and a matching repaired snapshot. This verifies the snapshot and writes the classical inventory, passage decisions and model agreement tables. It leaves the MIDI and snapshot untouched.

Register a passage only after inspecting an edition. Record the PDF page, lesson hash, musical bar, onset and all notes at each anchored tick using the snapshot ordinals. Enter hand assignments from the notation. Use null for any uncertain hand or missing finger number. Never infer a finger number from the staff. The checker rejects incomplete alignments. A changed hash requires new inspection. Keep the evidence register local with the lessons.

Training from a matching repaired snapshot attaches edition evidence to the staged database. A supported hand can contribute to training even when a simultaneous grip would be impossible. This applies only to unchanged, masked, unreviewed notes in the training split. The base hand weight is 0.5 before normal balancing. See `score-training.json` for the added examples. The physical mask remains unchanged. Validation and test passages never enter training. The score benchmark counts hand agreement per passage. It measures neither fingering accuracy nor generalisation on unseen pieces.


## Current lesson review

Run `npm run --silent hands:quality` to scan the lessons without editing them. The JSON inventory includes note counts, long gaps, fast octave jumps, chord spans, rapid passages, very short notes and quiet attacks. Inspect each flag in context. Simple pair checks compare bar counts independently of playback tempo. The active dataset is `Hand-Training/lesson-review`. Keep the frozen split identities when changing difficulty suffixes. The raw v3 run is historical. The app uses the revised v4-1.10-1.75 model through the shared physical decoder. Only the runtime weights belong in src/practice/lessonWeights.json. Keep source scores, training databases and historical models under release. Permission to publish the trained weights has not been established.
