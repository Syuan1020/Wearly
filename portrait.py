"""Local clothed silhouette extraction and garment suggestions."""
from statistics import median
from functools import lru_cache
import colorsys
import vision,studio,clothing_mask

def outline(rows,aspect=None,side=False):
    # SegFormer clothing labels. Ignore background, bags and scarves.
    aspect=aspect or len(rows[0])/len(rows)
    lines=[]
    for y,row in enumerate(rows):
        runs=[]
        for x,v in enumerate(row):
            if v not in range(1,16): continue
            if runs and runs[-1][1]==x: runs[-1][1]+=1
            else: runs.append([x,x+1])
        if runs: lines.append((y,runs))
    if not lines: raise ValueError()
    top=lines[0][0]
    height=lines[-1][0]-top+1
    if height<.48*len(rows) or len(lines)<.93*height: raise ValueError()
    def region(ids):
        spans=[]
        for y,row in enumerate(rows):
            xs=[x for x,v in enumerate(row) if v in ids]
            if len(xs)>=2: spans.append((y,min(xs),max(xs)+1))
        return spans
    face=region({11})
    upper=region({4})
    lower=region({5,6})
    feet=region({8,9,10,12,13})
    if not face or not upper or not lower or not feet: raise ValueError()
    shoulder=upper[0][0]
    hip=lower[0][0]
    if not (face[0][0]<shoulder<hip<feet[-1][0] and .09<(shoulder-top)/height<.35
            and .30<(hip-top)/height<.66 and (feet[-1][0]-top)/height>.81): raise ValueError()
    scale=645/height
    def box(spans,fraction):
        part=spans[:max(2,int(len(spans)*fraction))]
        return [round(median((a+b)/2 for _,a,b in part),1),round(median(b-a for _,a,b in part),1)]
    chest=box(upper,.65)
    waist=box(lower,.28)
    center=(chest[0]+waist[0])/2
    if abs(chest[0]-waist[0])>.13*height or not 45<waist[1]*scale*aspect<245: raise ValueError()
    if any((b-a)*scale*aspect>365 for _,runs in lines for a,b in runs): raise ValueError()
    indexed=dict(lines)
    # SegFormer resizes the input to a square. Undo that stretch before fitting.
    ratio=aspect*len(rows)/len(rows[0])
    def band(spans,y):
        widths=[(b-a)*ratio*scale for j,a,b in spans if abs(y-j)<=max(2,height*.027)]
        if len(widths)<2: raise ValueError()
        return round(median(widths),2)
    trunk=[band(upper,shoulder+(hip-shoulder)*q) for q in (.18,.42,.84)]
    trunk.append(band(lower,hip+(top+height-hip)*.12))
    # Collect only widths. No face texture, identifying landmarks or source images.
    def limb(q,head=False):
        widths=[]
        for y,runs in lines:
            if abs((y-top)/height-q)>.025: continue
            if head:
                if len(runs)==1: widths.append(runs[0][1]-runs[0][0])
                continue
            if not side and len(runs)!=2: continue
            widths.append(max(b-a for a,b in runs))
        if len(widths)<2: return None
        v=median(widths)*scale*ratio
        return round(v,2) if (35 if head else 15)<v<(110 if head else 95) else None
    detail=[limb(.064,True),limb(.6),limb(.78),limb(.91)]
    if side:
        if not all(35<v<200 for v in trunk): raise ValueError()
        return dict(bands=trunk,detail=detail,level=round((hip-top)/height,4))
    def corrected(point):
        return [round(v*ratio,3) for v in point]
    return dict(lines=[[corrected(pair) for pair in indexed.get(y,[])] for y in range(top,top+height)],
                center=center*ratio,upper=corrected(chest),lower=corrected(waist),
                shoulder=shoulder-top,hip=hip-top,bands=trunk,detail=detail)

TYPES=[
 ('上衣','短袖T恤','short sleeve t-shirt'),('上衣','長袖T恤','long sleeve t-shirt'),
 ('上衣','襯衫','button down shirt'),('上衣','針織衫','knitted sweater'),
 ('上衣','連帽上衣','hoodie'),('上衣','外套','jacket'),('上衣','背心','tank top'),
 ('下身','牛仔褲','denim jeans'),('下身','長褲','trousers'),('下身','短褲','shorts'),
 ('下身','裙子','skirt'),('鞋子','運動鞋','running shoes'),('鞋子','休閒鞋','casual sneakers'),
 ('鞋子','樂福鞋','loafers'),('鞋子','靴子','boots'),('鞋子','涼鞋','sandals'),
 ('其他','洋裝','one piece dress'),('其他','包包','handbag')]

@lru_cache(maxsize=1)
def prompts():
    torch,model,_,tokenizer,device=vision.load()
    with torch.inference_mode():
        return model.encode_text(tokenizer(['a product photo of '+t for _,_,t in TYPES]).to(device),normalize=True)

def color(rgb):
    h,s,v=colorsys.rgb_to_hsv(*[c/255 for c in rgb])
    if v<.19: return '黑色'
    if s<.10: return '白色' if v>.87 else '灰色'
    h*=360
    if 15<h<55 and s<.32 and v>.68: return '米色'
    if 12<h<48 and v<.72: return '棕色'
    if (h>325 or h<12) and v>.78 and s<.55: return '粉色'
    for bound,name in [(15,'紅'),(44,'橘'),(70,'黃'),(170,'綠'),(255,'藍'),(290,'紫'),(340,'粉'),(361,'紅')]:
        if h<bound: return name+'色'

def recognize(photo):
    from PIL import Image
    im=studio.decode(photo)
    shade=''
    views=[im]
    try:
        piece=studio.cut(im.copy())
        tiny=piece.copy()
        tiny.thumbnail((64,64))
        pixels=[p for p in tiny.getdata() if p[3]>190]
        if pixels: shade=color([median(ch) for ch in list(zip(*pixels))[:3]])
        bg=Image.new('RGB',piece.size,'white')
        bg.paste(piece,mask=piece.getchannel('A'))
        views.append(bg)
    except (ImportError,RuntimeError,ValueError,OSError): pass
    with vision.LOCK:
        torch,model,prep,_,device=vision.load()
        with torch.inference_mode():
            images=model.encode_image(torch.stack([prep(v) for v in views]).to(device),normalize=True)
            scores=(images@prompts().T).mean(0)
            picks=scores.topk(3).indices.tolist()
    return dict(candidates=[dict(slot=TYPES[i][0],name=shade+TYPES[i][1]) for i in picks],
                cut=len(views)>1)

def handle(p):
    try:
        if p['op']=='portrait':
            with clothing_mask.LOCK:
                im=studio.decode(p['photo'])
                aspect=im.width/im.height if isinstance(im.width,int) else None
                return dict(profile=outline(clothing_mask.predict(im).tolist(),aspect,p.get('side') is True))
        return recognize(p['photo'])
    except ValueError:
        if p.get('side') is True:
            return dict(error='側面輪廓不清楚，請全身入鏡、側身站直，手臂稍微向前移開腰部。')
        return dict(error='請用單人正面全身照，頭腳入鏡、雙手自然垂下，上下身分開穿。' if p['op']=='portrait' else '圖片無法辨識，請換一張單品照。')
    except Exception:
        return dict(error='請確認本機 SegFormer 可用。' if p['op']=='portrait' else '請確認本機 FashionCLIP 可用，或改用手動填寫。')
