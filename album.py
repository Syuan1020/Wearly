"""Local-only gallery. Keep images out of normal wardrobe state."""
import json, uuid
from datetime import datetime

def handle(db,p):
    db.execute('CREATE TABLE IF NOT EXISTS fits (id TEXT PRIMARY KEY, created TEXT, label TEXT, photo TEXT, rating TEXT)')
    db.execute('CREATE TABLE IF NOT EXISTS batch_meta (id TEXT PRIMARY KEY, body TEXT)')
    op=p['op']
    if op=='albumList':
        meta=dict(db.execute('SELECT id,body FROM batch_meta'))
        return dict(rows=[dict(id=i,time=t,label=l,meta=json.loads(meta[i]) if i in meta else None,rating=json.loads(r) if r else None)
            for i,t,l,r in db.execute('SELECT id,created,label,rating FROM fits ORDER BY rowid DESC')])
    if op=='albumSave':
        import studio
        photo=p['photo']
        im=studio.decode(photo)
        if max(im.size)>1024: raise ValueError()
        key=uuid.uuid4().hex
        db.execute('INSERT INTO fits VALUES(?,?,?,?,NULL)',(key,datetime.now().isoformat(timespec='seconds'),p['label'][:180],photo))
        if 'batch' in p:
            from pathlib import Path
            meta=dict(batch=str(uuid.UUID(p['batch'])),position=int(p['position']),batchSize=int(p['batchSize']),ids=p['ids'])
            if not 1<=meta['position']<=meta['batchSize']<=3: raise ValueError()
            try:
                latest=json.loads(Path(__file__).with_name('gpu_pair_status.json').read_text(encoding='utf8'))
                if latest['pair']==p['pairId'] and latest['stage']=='done': meta['gpu']=latest
            except (OSError,ValueError,KeyError): pass
            db.execute('INSERT INTO batch_meta VALUES(?,?)',(key,json.dumps(meta)))
        return dict(id=key)
    key=p['id']
    if op=='albumDelete':
        if not db.execute('DELETE FROM fits WHERE id=?',(key,)).rowcount: raise ValueError()
        db.execute('DELETE FROM batch_meta WHERE id=?',(key,))
        return dict(ok=True)
    if op=='albumPhoto':
        row=db.execute('SELECT photo FROM fits WHERE id=?',(key,)).fetchone()
        if row: return dict(photo=row[0])
    raise ValueError()
