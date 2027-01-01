"""Local semantic clothing masks. Only the explicit installer contacts Hugging Face."""
from functools import lru_cache
from threading import Lock
import studio

MODEL='Xenova/segformer_b2_clothes'
FILENAME='onnx/model.onnx'
LOCK=Lock()
LABELS={'上衣':(4,), '下身':(5,6)}

@lru_cache(maxsize=1)
def session():
    from huggingface_hub import hf_hub_download
    import onnxruntime as ort
    path=hf_hub_download(MODEL,FILENAME,local_files_only=True)
    opts=ort.SessionOptions()
    opts.intra_op_num_threads=4
    return ort.InferenceSession(str(path),sess_options=opts,providers=['CPUExecutionProvider'])

def predict(im):
    import numpy as np
    from PIL import Image
    net=session()
    rgb=np.asarray(im.resize((512,512),Image.Resampling.BILINEAR),dtype=np.float32)/255.
    x=(rgb-[.485,.456,.406])/[.229,.224,.225]
    tensor=np.ascontiguousarray(x.transpose(2,0,1)[None],dtype=np.float32)
    logits=net.run(None,{net.get_inputs()[0].name:tensor})[0][0]
    if logits.shape[0]!=18 or not np.isfinite(logits).all(): raise ValueError('Unexpected output')
    return np.argmax(logits,axis=0).astype('uint8')

def skirt_spans(rows):
    # Bridge the upper gap between trouser legs. Keep lower legs separate.
    bounds=[]
    for y,row in enumerate(rows):
        xs=[i for i,v in enumerate(row) if v]
        if xs: bounds.append((y,xs[0],xs[-1]))
    if not bounds: return []
    mid=(bounds[0][0]+bounds[-1][0])//2
    width=len(rows[0])
    return [(y,max(0,left-2),min(width,right+3)) for y,left,right in bounds
            if y<=mid and right-left<width*.55]

def leg_extensions(labels,selected):
    """Follow visible leg pixels connected to the hem, stopping above each ankle."""
    h,w=len(labels),len(labels[0])
    last={}
    pixels={12:[],13:[]}
    for y,row in enumerate(labels):
        current={}
        for x,kind in enumerate(row):
            if kind not in pixels: continue
            if y and any(last.get(j)==kind or selected[y-1][j]
                   for j in range(max(0,x-2),min(w,x+3))):
                current[x]=kind
        # Propagate sideways only through the same semantic leg.
        for step in (1,-1):
            for x in range(w) if step==1 else reversed(range(w)):
                if current.get(x-step)==row[x] and row[x] in pixels:
                    current[x]=row[x]
        for x,kind in current.items():
            pixels[kind].append((y,x))
        last=current
    for leg in pixels.values():
        if not leg or leg[-1][0]-leg[0][0]<h*.08: continue
        cutoff=leg[-1][0]-max(1,round(h*.012))
        for y,x in leg:
            if y<=cutoff: yield y,x

def build_mask(labels,slot,size,skirt=False,long_pants=False):
    import numpy as np
    from PIL import Image,ImageFilter
    selected=np.isin(labels,LABELS[slot])
    if not .005<selected.mean()<.72: return None
    if long_pants and slot=='下身' and not skirt:
        for y,x in leg_extensions(labels.tolist(),selected.tolist()):
            selected[y,x]=True
    # Expand at clothing edges only into background and the original garment.
    layer=Image.fromarray(selected.astype('uint8')*255).filter(ImageFilter.MaxFilter(5))
    safe=np.where(selected|(labels==0),np.asarray(layer),0).astype('uint8')
    if skirt and slot=='下身':
        for y,a,b in skirt_spans(selected):
            safe[y,a:b]=np.where(labels[y,a:b]==0,255,safe[y,a:b])
    mask=Image.fromarray(safe).resize(size,Image.Resampling.BILINEAR).point(lambda v:255 if v>=128 else 0)
    if not .005<mask.histogram()[255]/(size[0]*size[1])<.74: return None
    return mask

def compare_shape(label,skirts,pants,pixels):
    import re
    expected='裙裝' if re.search('裙|skirt',label,re.I) else '褲裝' if re.search('褲|trousers|jeans|shorts|pants',label,re.I) else None
    if not expected: return dict(state='unknown',message='目標單品沒有明確的裙裝或褲裝標籤。')
    if skirts+pants < pixels*.01 or max(skirts,pants)<.75*(skirts+pants):
        return dict(state='unknown',message='下身輪廓不夠清楚，請對照原商品。')
    actual='裙裝' if skirts>pants else '褲裝'
    if expected==actual:
        return dict(state='match',message='下身辨識為'+actual+'，與目標類別相符。顏色、長度與花紋請另行核對。')
    return dict(state='mismatch',message='目標是'+expected+'，成品較像'+actual+'。請用單件模式檢查遮罩，補選裙襬或褲腳後再生成。')

def check_result(photo,label):
    try:
        with LOCK:
            labels=predict(studio.decode(photo))
            return compare_shape(label,int((labels==5).sum()),int((labels==6).sum()),labels.size)
    except Exception:
        return dict(state='unknown',message='本機辨識未完成，請確認 SegFormer 模型已安裝。')

def record(slot,result):
    if slot not in LABELS: return
    import json,uuid
    from datetime import datetime
    target=studio.ROOT/('mask_top_status.json' if slot=='上衣' else 'mask_bottom_status.json')
    temp=target.with_suffix('.'+uuid.uuid4().hex+'.tmp')
    try:
        temp.write_text(json.dumps(dict(time=datetime.now().astimezone().isoformat(timespec='seconds'),
            model=MODEL,slot=slot,ok='mask' in result),ensure_ascii=False),encoding='utf8')
        temp.replace(target)
    except OSError: pass

def handle(p):
    slot=p.get('slot')
    if slot not in LABELS: return dict(error='請選擇上衣或下身。')
    try:
        with LOCK:
            im=studio.decode(p['person'])
            if im.size!=(768,1024): raise ValueError('alignment')
            mask=build_mask(predict(im),slot,im.size,p.get('skirt') is True,p.get('longPants') is True)
            if mask is None: return dict(error='未可靠辨識到'+slot+'，請手動塗選。')
            return dict(mask='data:image/png;base64,'+studio.encode(mask,'PNG'))
    except (ImportError,OSError):
        return dict(error='請執行 setup_mask.bat 安裝本機分割模型，或改用手動塗選。')
    except Exception as exc:
        return dict(error='自動選取失敗（'+type(exc).__name__+'），保留原有塗選。')

if __name__=='__main__':
    from huggingface_hub import hf_hub_download
    from PIL import Image
    import numpy as np
    hf_hub_download(MODEL,FILENAME)
    predict(Image.new('RGB',(512,512),'gray'))
    sample=np.zeros((128,128),dtype='uint8')
    sample[25:60,35:90]=4
    sample[60:110,35:90]=6
    sample[24,60]=11
    for slot,inside,outside in [('上衣',(60,40),(60,80)),('下身',(60,80),(60,40))]:
        test=build_mask(sample,slot,(128,128))
        assert test.getpixel(inside)==255 and test.getpixel(outside)==test.getpixel((60,24))==0
    print('SegFormer CPU inference OK')
