"""Local photo ranking. Images never leave this process."""
import base64
import io
import threading
from pathlib import Path
from functools import lru_cache
from importlib.util import find_spec

MODEL = 'hf-hub:Marqo/marqo-fashionCLIP'
LOCK = threading.Lock()
def available():
    return all(find_spec(m) is not None for m in ('torch','open_clip','PIL'))

@lru_cache(maxsize=1)
def load():
    import torch,open_clip
    device='cuda' if torch.cuda.is_available() else 'cpu'
    model,_,preprocess=open_clip.create_model_and_transforms(MODEL,device=device)
    return torch,model.eval(),preprocess,open_clip.get_tokenizer(MODEL),device

def image(i):
    from PIL import Image
    if i['photo']:
        with Image.open(io.BytesIO(base64.b64decode(i['photo'].split(',',1)[1]))) as im:
            if im.width*im.height>16000000: raise ValueError('image size')
            return im.convert('RGB')
    with Image.open(Path(__file__).with_name('items.png')) as im:
        y,x=divmod(int(i['id']),3)
        w,h=im.width//3,im.height//3
        return im.crop((x*w,y*h,(x+1)*w,(y+1)*h)).convert('RGB')

# IDs are immutable. Only keep vectors in memory.
vectors={}
def rank(items,text='',reference=None):
    with LOCK:
        torch,model,prep,tokenizer,device=load()
        ids=[i['id'] for i in items]
        for k in set(vectors)-set(ids): del vectors[k]
        missing=[i for i in items if i['id'] not in vectors]
        with torch.inference_mode():
            for n in range(0,len(missing),8):
                batch=missing[n:n+8]
                pixels=torch.stack([prep(image(i)) for i in batch]).to(device)
                encoded=model.encode_image(pixels,normalize=True).cpu()
                vectors.update({i['id']:v.clone() for i,v in zip(batch,encoded)})
            if reference:
                q=vectors[reference]
            else:
                q=model.encode_text(tokenizer([text]).to(device),normalize=True)[0].cpu()
            sims=torch.stack([vectors[k] for k in ids]) @ q
            return [ids[j] for j in sims.argsort(descending=True).tolist() if ids[j]!=reference]

if __name__=='__main__':
    from app import initial
    ids=rank(initial()['items'],'white sneakers')
    print('FashionCLIP loaded:',load()[-1],'search results:',len(ids),'first ID:',ids[0])
