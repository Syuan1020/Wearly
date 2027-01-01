"""Append missing footwear only. Do not touch the personal closet."""
from collections import Counter
from contextlib import closing
from pathlib import Path
import io, math, sqlite3, struct
import catalog, vision, check_catalog

REPO='ashraq/fashion-product-images-small'
TYPES={'Sports Shoes':'運動鞋','Casual Shoes':'休閒鞋','Formal Shoes':'正式鞋',
       'Heels':'高跟鞋','Flats':'平底鞋','Sandals':'涼鞋'}

def candidates(rows):
    for r in rows:
        kind=r['articleType']
        if r['masterCategory']!='Footwear' or kind not in TYPES or r['gender'] not in ('Men','Women','Unisex'):
            continue
        image=r['image']
        raw=image.get('bytes') if isinstance(image,dict) else image
        if not raw or not isinstance(raw,bytes): continue
        color=(r['baseColour'] or '').lower()
        name=next((k+'色' for k,v in catalog.COLORS.items() if v in color),'')+TYPES[kind]
        tags=' '.join([kind,color,r['gender'],r['usage'] or '',r['productDisplayName'] or ''])
        yield 'fpi'+str(int(r['id'])),name+' · FPI',tags,raw

def photos():
    import pyarrow.parquet as pq
    from huggingface_hub import HfApi,hf_hub_download
    info=HfApi().dataset_info(REPO)
    for f in sorted(x.rfilename for x in info.siblings if x.rfilename.endswith('.parquet')):
        print('Loading',f,flush=True)
        path=hf_hub_download(REPO,f,repo_type='dataset',revision=info.sha)
        for batch in pq.ParquetFile(path).iter_batches(batch_size=256):
            yield from candidates(batch.to_pylist())

def encoder():
    from PIL import Image
    torch,model,prep,_,device=vision.load()
    print('FashionCLIP device',device,flush=True)
    def encode(photo):
        with Image.open(io.BytesIO(photo)) as im, torch.inference_mode():
            x=prep(im.convert('RGB')).unsqueeze(0).to(device)
            return model.encode_image(x,normalize=True)[0].float().cpu().numpy().astype('<f4').tobytes()
    return encode

def fill(db,source=photos,load=encoder,resize=catalog.thumbnail):
    counts=Counter()
    ids,seen,vecs=set(),set(),set()
    for key,slot,photo,model,vec in db.execute('SELECT id,slot,photo,model,vec FROM products'):
        if model!=vision.MODEL or not math.isclose(math.hypot(*struct.unpack('<512f',vec)),1,abs_tol=.001):
            raise ValueError('Existing vector failed validation')
        counts[slot]+=1
        ids.add(key)
        seen.add(photo)
        vecs.add(vec)
    if counts['上衣']!=30 or counts['下身']!=30 or len(ids)!=60+counts['鞋子'] or counts['鞋子']>30:
        raise ValueError('Expected 30 tops, 30 bottoms and 0-30 shoes')
    if counts['鞋子']==30: return
    encode=load()
    for key,name,tags,raw in source():
        if key in ids: continue
        try: photo=resize(raw)
        except (OSError,ValueError): continue
        if photo in seen: continue
        vec=encode(photo)
        if vec in vecs or not math.isclose(math.hypot(*struct.unpack('<512f',vec)),1,abs_tol=.001): continue
        with db:
            db.execute('BEGIN IMMEDIATE')
            if db.execute('SELECT count(*) FROM products').fetchone()[0]!=len(ids):
                raise RuntimeError('Catalog changed. Stop other imports and retry.')
            db.execute('INSERT INTO products VALUES(?,?,?,?,?,?,?)',(key,name,'鞋子',tags,photo,vision.MODEL,vec))
        ids.add(key)
        seen.add(photo)
        vecs.add(vec)
        print(len(ids),'/ 90 indexed',flush=True)
        if len(ids)==90: return
    raise RuntimeError('Not enough distinct shoes')

if __name__=='__main__':
    path=Path(__file__).with_name('catalog.db')
    with closing(sqlite3.connect(path.as_uri()+'?mode=rw',uri=True)) as db:
        fill(db)
    if not check_catalog.audit(path,decode=True): raise SystemExit(1)
