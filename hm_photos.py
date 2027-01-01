"""Use embedded photos and captions, never follow per-item URLs."""
from collections import Counter
import hashlib
import re

REPO='tomytjandra/h-and-m-fashion-caption'
SOURCE='https://huggingface.co/datasets/'+REPO
GROUPS={
    '上衣':{'T 恤':'t[ -]?shirts?|tees?', '襯衫':'shirts?|blouses?', '帽T':'hoodies?', '針織衫':'jumpers?|sweaters?|cardigans?', '上衣':'tops?|sweatshirts?'},
    '下身':{'牛仔褲':'jeans', '長褲':'trousers|pants|joggers|leggings', '短褲':'shorts', '裙子':'skirts?'},
    '鞋子':{'運動鞋':'trainers|sneakers|running shoes|sports shoes', '靴子':'boots|booties', '涼鞋':'sandals|flip[ -]?flops', '休閒鞋':'loafers|moccasins|espadrilles', '鞋子':'shoes|pumps|ballerinas|brogues|plimsolls|mules'}
}
PATTERNS=[(slot,name,re.compile(r'\b(?:'+expr+r')\b')) for slot,types in GROUPS.items() for name,expr in types.items()]
COLORS={'black':'黑色','white':'白色','blue':'藍色','navy':'深藍色','red':'紅色','grey':'灰色','green':'綠色','beige':'米色','brown':'棕色','pink':'粉色','yellow':'黃色','orange':'橘色','purple':'紫色'}

def describe(text):
    text=' '.join((text or '').lower().split())
    lead=re.split(r'\b(?:with|featuring|made from)\b',text,1)[0][:95]
    if re.search(r'\b(?:baby|kids?|children|boys?|girls?|newborn|tights|underwear|bra|bikini|dress|dresses|socks?|pyjamas|swimwear|swimsuit|jumpsuit|bodysuit|set|pack|jacket|coat|top hat)\b',lead):
        return
    hits=[(m.start(),i,slot,name) for i,(slot,name,rx) in enumerate(PATTERNS) if (m:=rx.search(lead))]
    if not hits: return
    _,_,slot,name=min(hits)
    color=next((COLORS[t] for t in lead.split() if t in COLORS),'')
    return slot,color+name,text

def select(files,read_text,need):
    pool=[]
    remaining=need.copy()
    for filename in files:
        counts=Counter(x[0] for t in read_text(filename) if (x:=describe(t)))
        pool.append((filename,counts))
        print('Captions',filename,dict(counts),flush=True)
        if all(sum(c[s] for _,c in pool)>=need[s]+4 for s in need if need[s]>0): break
    while pool and any(remaining.values()):
        best=max(pool,key=lambda entry:sum(min(n,entry[1][s]) for s,n in remaining.items()))
        pool.remove(best)
        if not any(remaining[s] and best[1][s] for s in remaining): break
        yield best[0]
        remaining.subtract(best[1])
        remaining=+remaining
    for filename,counts in pool:
        if any(counts[s] for s in need): yield filename

def embedded(limit,db,model,thumbnail):
    import pyarrow.parquet as pq
    from huggingface_hub import HfFileSystem,hf_hub_download,HfApi,try_to_load_from_cache
    info=HfApi().dataset_info(REPO)
    files=sorted(f.rfilename for f in info.siblings if f.rfilename.endswith('.parquet'))
    if not files: raise RuntimeError('No caption files found')
    fs=HfFileSystem()
    coverage={}
    def captions(f):
        cached=try_to_load_from_cache(REPO,f,repo_type='dataset',revision=info.sha)
        path=f'datasets/{REPO}@{info.sha}/{f}'
        with (open(cached,'rb') if isinstance(cached,str) else fs.open(path,'rb',block_size=131072)) as stream:
            texts=pq.ParquetFile(stream).read(columns=['text']).column(0).to_pylist()
            coverage[f]={m[0] for t in texts if (m:=describe(t))}
            return texts
    need=Counter({s:(limit+2-i)//3 for i,s in enumerate(GROUPS)})
    known=set()
    for slot,photo in db.execute('SELECT slot,photo FROM products WHERE model=?',(model,)):
        need[slot]=max(0,need[slot]-1)
        known.add(hashlib.sha256(photo).digest())
    try:
        order=list(select(files,captions,need))
        order.extend(f for f in files if f not in order and f not in coverage)
    except Exception as exc:
        print('Caption preview unavailable, using sequential downloads:',type(exc).__name__,flush=True)
        order=files
    for f in order:
        if f in coverage and not any(need[s] for s in coverage[f]): continue
        print('Loading embedded images',f,flush=True)
        path=hf_hub_download(REPO,f,repo_type='dataset',revision=info.sha)
        parquet=pq.ParquetFile(path)
        for batch in parquet.iter_batches(columns=['text','image'],batch_size=16):
            for row in batch.to_pylist():
                match=describe(row['text'])
                if not match: continue
                slot,name,tags=match
                if need[slot]<=0: continue
                image=row['image']
                raw=image.get('bytes') if isinstance(image,dict) else image
                if not isinstance(raw,bytes) or not raw: continue
                key='c'+hashlib.sha256(raw).hexdigest()[:24]
                try:
                    photo=thumbnail(raw)
                except (ValueError,OSError):
                    continue
                digest=hashlib.sha256(photo).digest()
                if digest in known: continue
                known.add(digest)
                need[slot]-=1
                yield key,name,slot,tags,photo
                if not any(need.values()): return
