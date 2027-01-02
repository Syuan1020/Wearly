"""Separate catalog. Downloading data is explicit, via the CLI only."""
import base64, csv, io, sqlite3, json, re, sys, random
from contextlib import closing
from pathlib import Path
from hm_photos import embedded,SOURCE
import vision

ROOT=Path(__file__).resolve().parent
DB=ROOT/'catalog.db'
TEXT_SAMPLE_MODEL='hm-sample-text'
ZONES={'Garment Upper body':'上衣','Garment Lower body':'下身','Shoes':'鞋子'}
TYPES={'上衣':{'Shirt','T-shirt','Sweater','Blouse','Top','Polo shirt','Hoodie'},
       '下身':{'Trousers','Skirt','Shorts','Jeans'},
       '鞋子':{'Sneakers','Boots','Sandals','Shoes','Flat shoe','Pumps','Ballerinas','Heeled sandals','Other shoe'}}
COLORS={'黑':'black','白':'white','藍':'blue','紅':'red','灰':'grey','綠':'green','米':'beige','棕':'brown'}
def connect():
    db=sqlite3.connect(DB,timeout=10)
    db.row_factory=sqlite3.Row
    db.execute('CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, name TEXT, slot TEXT, tags TEXT, photo BLOB, model TEXT, vec BLOB)')
    return db

def card(r):
    return dict(id=r['id'],name=r['name'],slot=r['slot'],tags=r['tags'],photo='data:image/jpeg;base64,'+base64.b64encode(r['photo']).decode(),catalog=True,wash=False,likes=0)

def get(id):
    with closing(connect()) as db:
        row=db.execute('SELECT * FROM products WHERE id=?',(id,)).fetchone()
        if not row: raise ValueError('Unknown product')
        return card(row)

def query(p,*,planning=False):
    slot=p.get('slot','')
    text=p.get('text','').strip()[:100]
    offset=max(0,int(p.get('offset',0)))
    mode='商品編號'
    with closing(connect()) as db:
        total=db.execute('SELECT count(*) FROM products').fetchone()[0]
        rows=db.execute("SELECT id,name,tags FROM products WHERE (?='' OR slot=?) ORDER BY id",(slot,slot)).fetchall()
        ids=[r['id'] for r in rows]
        if text and rows:
            try:
                if not vision.available(): raise ImportError()
                import numpy as np
                with vision.LOCK:
                    torch,model,_,tok,device=vision.load()
                    with torch.inference_mode():
                        vec=model.encode_text(tok([p.get('english') or text]).to(device),normalize=True)[0].float().cpu().numpy()
                ranked=[]
                cur=db.execute("SELECT id,vec FROM products WHERE (?='' OR slot=?) AND model=?",(slot,slot,vision.MODEL))
                while batch:=cur.fetchmany(1024):
                    matrix=np.frombuffer(b''.join(row['vec'] for row in batch),dtype='<f4').reshape(len(batch),-1)
                    ranked.extend(zip((matrix@vec).tolist(),[row['id'] for row in batch]))
                if not ranked: raise ValueError()
                ids=[k for _,k in sorted(ranked,reverse=True)]
                mode='FashionCLIP 相似度'
            except Exception:
                mode='文字比對（模型不可用）'
                ids=[r['id'] for r in rows if all(t.lower() in (r['name']+' '+r['tags']).lower() for t in text.split())]
        if planning:
            lookup={r['id']:r for r in rows}
            cards=[dict(lookup[k],slot=slot,catalog=True,wash=False,likes=0) for k in ids]
        else:
            cards=[card(db.execute('SELECT * FROM products WHERE id=?',(k,)).fetchone()) for k in ids[offset:offset+12]]
        return dict(items=cards,total=total,count=len(ids),mode=mode)

def rows_from_source(folder):
    if folder:
        with (folder/'articles.csv').open(encoding='utf-8-sig',newline='') as f:
            yield from csv.DictReader(f)
def candidates(rows):
    pools={z:[] for z in TYPES}
    for r in rows:
        slot=ZONES.get(r.get('product_group_name'))
        if not slot or r.get('product_type_name') not in TYPES[slot]: continue
        if r.get('index_group_name') not in ('Ladieswear','Menswear','Sport'): continue
        key=str(r['article_id']).zfill(10)
        if not re.fullmatch('[0-9]{10}',key): continue
        color=r.get('colour_group_name') or ''
        cn=next((k+'色' for k,v in COLORS.items() if v in color.lower()),'')
        kind=r['product_type_name']
        tags=' '.join([cn,color,kind,r['index_group_name']])
        pools[slot].append((key,r.get('prod_name') or kind,slot,tags,r.get('image_url')))
    rng=random.Random(42)
    for a in pools.values(): rng.shuffle(a)
    while any(pools.values()):
        for a in pools.values():
            if a: yield a.pop()

def local_photos(folder):
    for key,name,slot,tags,_ in candidates(rows_from_source(folder)):
        try:
            photo=thumbnail((folder/'images'/key[:3]/(key+'.jpg')).read_bytes())
        except (ValueError,OSError):
            continue
        yield key,name,slot,tags,photo

def thumbnail(raw):
    from PIL import Image
    if len(raw)>8000000: raise ValueError('Oversize')
    with Image.open(io.BytesIO(raw)) as im:
        if im.width*im.height>20000000: raise ValueError('Oversize')
        im.thumbnail((640,640))
        out=io.BytesIO()
        im.convert('RGB').save(out,format='JPEG',quality=88)
        return out.getvalue()

def build(limit,folder=None):
    if not 1<=limit<=100000: raise ValueError('Invalid target')
    with closing(connect()) as db:
        done={r[0] for r in db.execute('SELECT id FROM products WHERE model=?',(vision.MODEL,))}
        if len(done)>=limit: return len(done)
        torch,model,prep,_,device=vision.load()
        print('Device:',device,'Target:',limit,flush=True)
        pending=[]
        def flush():
            if not pending: return
            with torch.inference_mode():
                batch=torch.stack([x[-1] for x in pending]).to(device)
                vecs=model.encode_image(batch,normalize=True).float().cpu().numpy()
            with db:
                db.executemany('INSERT OR REPLACE INTO products VALUES (?,?,?,?,?,?,?)',
                    [(*x[:-1],vision.MODEL,v.astype('<f4').tobytes()) for x,v in zip(pending,vecs)])
            done.update(x[0] for x in pending)
            pending.clear()
            print(len(done),'indexed',flush=True)
        from PIL import Image
        print('Selecting products...',flush=True)
        source=local_photos(folder) if folder else embedded(limit,db,vision.MODEL,thumbnail)
        for key,name,slot,tags,photo in source:
            if 'hm'+key in done or any(x[0]=='hm'+key for x in pending): continue
            tensor=prep(Image.open(io.BytesIO(photo)).convert('RGB'))
            pending.append(('hm'+key,name,slot,tags,photo,tensor))
            if len(done)==0 or len(pending)>=8 or len(done)+len(pending)>=limit: flush()
            if len(done)>=limit: break
        flush()
        if len(done)<limit: raise RuntimeError(f'Only {len(done)} of {limit} indexed. Check source fields and available images.')
        return len(done)

if __name__=='__main__':
    print('H&M photos -',SOURCE,flush=True)
    print('Total indexed:',build(int(sys.argv[1]) if len(sys.argv)>1 else 90,Path(sys.argv[2]) if len(sys.argv)>2 else None))
