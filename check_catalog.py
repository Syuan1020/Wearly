"""Read-only by default. Run next to catalog.py."""
import math
import sqlite3
import struct
import sys
from collections import Counter
from contextlib import closing
from pathlib import Path
from catalog import TEXT_SAMPLE_MODEL
import vision

def audit(path, target=90, decode=False):
    print('Database',path)
    if not path.is_file():
        print('Missing database')
        return False
    counts=Counter()
    errors=Counter()
    photos=set()
    vectors=set()
    text_samples=0
    with closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True)) as db:
        db.execute('BEGIN')
        if db.execute('PRAGMA integrity_check').fetchall()!=[('ok',)]:
            raise RuntimeError('SQLite integrity check failed')
        if decode:
            import io
            from PIL import Image
        for key,slot,photo,model,blob in db.execute('SELECT id,slot,photo,model,vec FROM products'):
            text_only = model == TEXT_SAMPLE_MODEL and blob == b''
            if text_only:
                text_samples += 1
            else:
                counts[slot] += 1
            if not key or slot not in ('上衣','下身','鞋子'):
                errors['invalid item']+=1
            try:
                if not photo or not photo.startswith(b'\xff\xd8') or not photo.endswith(b'\xff\xd9'):
                    raise ValueError()
                if decode:
                    with Image.open(io.BytesIO(photo)) as im:
                        im.load()
                if not text_only:
                    photos.add(photo)
            except (ValueError,OSError,AttributeError):
                errors['invalid JPEG']+=1
            if text_only:
                continue
            if model!=vision.MODEL or not isinstance(blob,bytes) or len(blob)!=2048:
                errors['wrong model or dimension']+=1
                continue
            v=struct.unpack('<512f',blob)
            if not math.isclose(math.hypot(*v),1,abs_tol=0.001):
                errors['invalid norm']+=1
                continue
            vectors.add(blob)
    total=sum(counts.values())
    print('Items',total,'by category',dict(counts))
    if text_samples:
        print('Text-search samples (outside the FashionCLIP target):',text_samples)
    print('Unique JPEGs',len(photos),'unique normalized FashionCLIP vectors (512D)',len(vectors))
    print('Errors',dict(errors))
    ok=total>=target and len(photos)==len(vectors)==total and len(counts)==3 and not errors
    print('PASS' if ok else 'INCOMPLETE')
    return ok

if __name__=='__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    path=Path(__file__).with_name('catalog.db')
    if '--resume' in sys.argv:
        import catalog
        try:
            catalog.build(90)
        finally:
            valid=audit(path,decode=True)
    else:
        valid=audit(path,decode=True)
    sys.exit(0 if valid else 1)
