"""Build a private experiment in a fresh staging directory. Preserve V3 and its splits."""
import collections, csv, hashlib, json, re, shutil, sqlite3, struct, subprocess, sys, unicodedata, zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

def attacks(file):
    with zipfile.ZipFile(file) as z:
        name = ET.fromstring(z.read('META-INF/container.xml')).find('.//{*}rootfile').get('full-path')
        root = ET.fromstring(z.read(name))
    if len(root.findall('part')) != 1:
        raise ValueError(file)
    start = 0
    div = 1
    tempos = {0:120}
    notes = []
    for measure in root.find('part').findall('measure'):
        cur = last = end = start
        for e in measure:
            div = int(e.findtext('divisions',div))
            d = int(e.findtext('duration',0))/div
            for sound in e.iter('sound'):
                if float(sound.get('tempo',0))>0:
                    tempos[round(cur,7)] = float(sound.get('tempo'))
            if e.tag=='backup': cur -= d
            if e.tag=='forward': cur += d
            if e.tag=='note':
                if e.find('chord') is None:
                    last = cur
                    cur += d
                end = max(end,last+d)
                p = e.find('pitch')
                staff = e.findtext('staff','1')
                if p is None or not d or staff not in ('1','2') or e.find("tie[@type='stop']") is not None:
                    continue
                pitch = (int(p.findtext('octave'))+1)*12 + dict(C=0,D=2,E=4,F=5,G=7,A=9,B=11)[p.findtext('step')] + int(float(p.findtext('alter','0')))
                marks = [f.text.strip() for f in e.iter('fingering') if f.text]
                finger = int(marks[0]) if len(marks)==1 and re.fullmatch('[1-5]',marks[0]) else 0
                notes.append((round(last,7), round(last+d,7),pitch,'RL'[int(staff)-1],finger))
            end = max(end,cur)
        start = end
    times = {}
    seconds = prev = 0
    bpm = 120
    for beat in sorted(set(tempos)|{x for n in notes for x in n[:2]}):
        seconds += (beat-prev)*60/bpm
        times[beat] = seconds
        prev,bpm = beat,tempos.get(beat,bpm)
    return [dict(time=times[t],duration=times[end]-times[t],midi=p,hand=h,finger=f,tick=round(t*960))
            for t,end,p,h,f in notes]

def confidence(notes):
    chords = collections.defaultdict(list)
    for n in notes: chords[n['tick']].append(n)
    two = len({n['hand'] for n in notes})==2
    for chord in chords.values():
        left,right = [[n['midi'] for n in chord if n['hand']==h] for h in 'LR']
        crossed = left and right and max(left)>=min(right)
        for n in chord:
            pitches = left if n['hand']=='L' else right
            ambiguous = crossed or len(set(pitches))!=len(pitches) or len(pitches)>5 or max(pitches)-min(pitches)>15
            n['weight'] = 0 if ambiguous or not two else 1.75 if n['finger'] else 1.10

def title_key(s):
    s = re.split(r'\s*[(\[]|\s+[-–—]\s+',s)[0]
    return re.sub(r'[^a-z0-9]','',unicodedata.normalize('NFKD',s.lower()))

def build(root,out):
    source = root/'Sources/Pianog'
    out.mkdir()
    shutil.copyfile(root/'Hand-Training/v3/training.sqlite',out/'training.sqlite')
    db = sqlite3.connect(out/'training.sqlite')
    db.executescript('DROP TABLE trained_moves; DROP TABLE predictions; CREATE TABLE printed(song INTEGER,ordinal INTEGER,finger INTEGER, PRIMARY KEY(song,ordinal));')
    existing = collections.defaultdict(set)
    for file,split in db.execute('SELECT file,split FROM lessons'):
        existing[title_key(Path(file).stem.split(' - ')[-2])].add(split)
    proc = subprocess.Popen(['node','--import','./scripts/ts-esbuild-hooks.mjs','scripts/hand-training/v4-features.mjs'],
                            stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
    catalog = list(csv.DictReader((source/'Catalogue.tsv').open(),delimiter='\t'))
    for row in catalog:
        path = source/row['Folder']/'file.mxl'
        side = path.with_suffix('.json')
        meta = json.loads(side.read_text(encoding='utf-8-sig')) if side.exists() else {}
        key = title_key(meta.get('official_title') or row['Title'])
        if not key: raise ValueError(path)
        prior = existing.get(key)
        bucket = int(hashlib.sha256(key.encode()).hexdigest(),16)%10
        split = ('test' if 'test' in prior else 'validation' if 'validation' in prior else 'train') if prior else ('test' if bucket==0 else 'validation' if bucket==1 else 'train')
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        song = db.execute('insert into lessons values(?,?,?,?,?,?,?,?,?,?)',
            ('Pianog/'+row['Number'], 'Pianog',row['Difficulty'],row['Folder'],digest,digest,key,split,0,0)).lastrowid
        notes = attacks(path)
        confidence(notes)
        if not notes: raise ValueError(path)
        print(json.dumps(notes),file=proc.stdin,flush=True)
        features = json.loads(proc.stdout.readline())
        batch = []
        for pos,(i,x) in enumerate(features):
            n = notes[i]
            h = n['hand']
            batch.append((song,pos,i,n['time'],n['duration'],n['midi'],n['tick'],h,h,h,n['weight'],struct.pack('<16f',*x)))
        db.executemany('insert into notes(song,position,ordinal,seconds,duration,pitch,tick,original,candidate,target,weight,features) values(?,?,?,?,?,?,?,?,?,?,?,?)',batch)
        db.executemany('insert into printed values(?,?,?)',((song,i,n['finger']) for i,n in enumerate(notes) if n['finger']))
    proc.stdin.close()
    if proc.wait(): raise RuntimeError('feature extraction failed')
    print(db.execute("select split,count(distinct song),count(*),sum(weight>0) from notes join lessons on lessons.rowid=song where category='Pianog' group by split").fetchall(),flush=True)
    db.commit()
    db.close()

if __name__=='__main__': build(Path('release/MIDI'),Path(sys.argv[1]))
