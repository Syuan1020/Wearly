"""CatVTON inference worker. Setup runs once, normal requests use local files only."""
import os, sys, json, io, base64, time
from pathlib import Path

ROOT=Path(__file__).resolve().parent
sys.path.append(str(ROOT/'.venv-ai'/'Lib'/'site-packages'))
SETUP=__name__=='__main__' and sys.argv[1:] in (['--setup'],['--verify'],['--verify-hd'])
OFFLINE=not SETUP or '--setup' not in sys.argv
if OFFLINE:
    os.environ['HF_HUB_OFFLINE']='1'
    os.environ['DIFFUSERS_OFFLINE']='1'
os.environ['HF_HUB_DISABLE_TELEMETRY']='1'
os.environ['HF_HUB_DISABLE_IMPLICIT_TOKEN']='1'
FILES={
 'stable-diffusion-v1-5/stable-diffusion-inpainting':('scheduler/scheduler_config.json','unet/config.json','unet/diffusion_pytorch_model.fp16.safetensors'),
 'stabilityai/sd-vae-ft-mse':('config.json','diffusion_pytorch_model.safetensors'),
 'zhengchong/CatVTON':('mix-48k-1024/attention/model.safetensors',)
}

CURRENT='startup'
def progress(stage,**fields):
    global CURRENT
    CURRENT=stage
    p=ROOT/('gpu_hd_status.json' if '--verify-hd' in sys.argv else 'gpu_verify_status.json' if '--verify' in sys.argv else 'gpu_setup_status.json' if SETUP else 'gpu_fit_status.json')
    temp=p.with_suffix('.tmp')
    temp.write_text(json.dumps(dict(stage=stage,time=time.strftime('%Y-%m-%d %H:%M:%S'),**fields)),encoding='utf8')
    temp.replace(p)
    print(stage,fields,file=sys.stderr,flush=True)

def checkpoints():
    from huggingface_hub import hf_hub_download
    paths=[]
    for repo,files in FILES.items():
        for name in files:
            if SETUP: progress('cached' if OFFLINE else 'download',file=name)
            paths.append(hf_hub_download(repo,name,local_files_only=OFFLINE))
    return paths

class PassThrough:
    def __call__(self,attn,hidden_states,encoder_hidden_states=None,attention_mask=None,**kwargs):
        return hidden_states

def adapt_vae(state):
    """Convert legacy VAE attention names without altering cached files."""
    mapping={'query':'to_q','key':'to_k','value':'to_v','proj_attn':'to_out.0'}
    fixed={}
    for name,tensor in state.items():
        key=name
        if '.mid_block.attentions.' in name:
            prefix,layer,part=name.rsplit('.',2)
            if layer in mapping:
                key=prefix+'.'+mapping[layer]+'.'+part
        if key in fixed: raise ValueError('Duplicate VAE tensor '+key)
        fixed[key]=tensor
    return fixed

def metrics():
    torch=sys.modules.get('torch')
    if torch is None or not torch.cuda.is_initialized(): return {}
    try:
        return dict(device=torch.cuda.get_device_name(),
                    peakMB=round(torch.cuda.max_memory_allocated()/1048576,1),
                    reservedMiB=round(torch.cuda.max_memory_reserved()/1048576,1))
    except Exception: return {}

def models(torch,dtype):
    schedule,net_cfg,net_file,vae_cfg,vae_file,attention=checkpoints()
    from diffusers import UNet2DConditionModel,AutoencoderKL,DDIMScheduler
    from safetensors.torch import load_file
    def load(cls,config,weights):
        progress('load_'+cls.__name__)
        with torch.device('meta'):
            model=cls.from_config(json.loads(Path(config).read_text(encoding='utf8')))
        tensors=load_file(weights)
        if cls is AutoencoderKL: tensors=adapt_vae(tensors)
        model.load_state_dict(tensors,strict=True,assign=True)
        return model.eval().requires_grad_(False)
    progress('loading')
    net=load(UNet2DConditionModel,net_cfg,net_file)
    progress('adapter')
    layers=torch.nn.ModuleList([m for name,m in net.named_modules() if name.endswith('.attn1')])
    state=load_file(attention)
    # Some exported ModuleLists enumerate projection children as well as their parents.
    # Reindex only complete attention blocks, never partially load an adapter.
    indexes=sorted(int(k.split('.')[0]) for k in state if k.endswith('.to_q.weight'))
    if len(indexes)!=len(layers):
        raise ValueError(f'Unexpected attention checkpoint: {len(indexes)} blocks for {len(layers)} layers')
    for layer,num in zip(layers,indexes):
        prefix=str(num)+'.'
        layer.load_state_dict({k[len(prefix):]:v for k,v in state.items() if k.startswith(prefix)},strict=True)
    for name,m in list(net.named_modules()):
        if name.endswith('.attn2'): m.set_processor(PassThrough())
    vae=load(AutoencoderKL,vae_cfg,vae_file)
    scheduler=DDIMScheduler.from_config(json.loads(Path(schedule).read_text(encoding='utf8')))
    progress('move_to_cuda')
    return net.to('cuda',dtype=dtype),vae.to('cuda',dtype=dtype),scheduler

def unpack(url,kind):
    from PIL import Image
    prefix='data:image/'+kind+';base64,'
    if not url.startswith(prefix): raise ValueError('format')
    with Image.open(io.BytesIO(base64.b64decode(url[len(prefix):],validate=True))) as im:
        if max(im.size)>1024 or im.format.lower()!=kind: raise ValueError('dimensions')
        return im.convert('L' if kind=='png' else 'RGB')

def inputs(p,size):
    from PIL import Image,ImageOps,ImageDraw
    if SETUP:
        base=Image.new('RGB',size,'silver')
        mask=Image.new('L',size,0)
        w,h=size
        ImageDraw.Draw(mask).rectangle((w*.22,h*.23,w*.78,h*.55),fill=255)
        return base,Image.new('RGB',size,'navy'),mask
    base=unpack(p['person'],'jpeg')
    mask=unpack(p['mask'],'png')
    cloth=unpack(p['cloth'],'jpeg')
    if base.size!=mask.size or base.width*4!=base.height*3: raise ValueError('alignment')
    mask=mask.resize(size).point(lambda v:255 if v>127 else 0)
    if not .005<mask.histogram()[255]/(size[0]*size[1])<.76: raise ValueError('mask')
    return base.resize(size),ImageOps.pad(cloth,size,color=(255,255,255)),mask

MODES={'eco':((384,512),24),'detail':((480,640),32),
       'hd':((576,768),32),'full':((768,1024),32)}

def run(p):
    import torch,numpy as np
    from PIL import Image, ImageFilter
    if not torch.cuda.is_available(): raise RuntimeError('CUDA unavailable')
    dtype=torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    quality='full' if SETUP and '--verify-hd' in sys.argv else p.get('quality','eco')
    size,steps=MODES[quality]
    if SETUP and not OFFLINE: steps=2
    base,cloth,mask=inputs(p,size)
    torch.cuda.reset_peak_memory_stats()
    progress('cuda',device=torch.cuda.get_device_name(),freeMB=torch.cuda.mem_get_info()[0]//1048576)
    net,vae,scheduler=models(torch,dtype)
    progress('encode',size=size,**metrics())
    rng=torch.Generator(device='cuda').manual_seed(4242)
    with torch.inference_mode():
        def pixels(im):
            return torch.tensor(np.array(im),device='cuda',dtype=dtype).permute(2,0,1)[None]/127.5-1
        def latent(x):
            return vae.encode(x).latent_dist.sample(generator=rng)*vae.config.scaling_factor
        keep=torch.tensor(np.array(mask)==0,device='cuda')[None,None]
        person=latent(pixels(base)*keep)
        garment=latent(pixels(cloth))
        region=torch.nn.functional.interpolate((~keep).to(dtype),size=person.shape[2:])
        # Reference and target share self-attention across two vertically stacked latent grids.
        marks=torch.cat((region,torch.zeros_like(region)),2)
        def condition(ref):
            return torch.cat((marks,torch.cat((person,ref),2)),1)
        positive,neutral=condition(garment),condition(torch.zeros_like(garment))
        scheduler.set_timesteps(steps,device='cuda')
        z=torch.randn(positive[:,:4].shape,dtype=dtype,device='cuda',generator=rng)*scheduler.init_noise_sigma
        progress('denoise',step=0,steps=steps,**metrics())
        for i,t in enumerate(scheduler.timesteps):
            sample=scheduler.scale_model_input(z,t)
            def predict(hint):
                return net(torch.cat((sample,hint),1),t,encoder_hidden_states=None).sample
            # Sequential guidance keeps peak activation memory below batched inference.
            eps=torch.lerp(predict(neutral),predict(positive),2.5)
            z=scheduler.step(eps,t,z,generator=rng).prev_sample
            if i%4==0: progress('denoise',step=i+1,steps=steps,**metrics())
        progress('decode',**metrics())
        rgb=vae.decode(z[:,:,:person.shape[2]]/vae.config.scaling_factor).sample[0]
        if not torch.isfinite(rgb).all(): raise RuntimeError('Nonfinite result')
        image=Image.fromarray(((rgb.float()+1)*127.5).clamp(0,255).byte().permute(1,2,0).cpu().numpy())
        # Feather only inside the editable region. Unmarked pixels are copied from the input.
        blend=mask.filter(ImageFilter.GaussianBlur(3))
        result=Image.composite(Image.composite(image,base,blend),base,mask)
        out=io.BytesIO()
        result.save(out,'PNG')
        torch.cuda.synchronize()
        stats=dict(size=size,steps=i+1,dtype=str(dtype),**metrics())
        if stats['steps']!=steps: raise RuntimeError('Incomplete denoising')
        progress('setup_ok' if SETUP else 'done',**stats)
        return dict(image='data:image/png;base64,'+base64.b64encode(out.getvalue()).decode(),stats=stats)

if __name__=='__main__':
    try:
        result=run({} if SETUP else json.load(sys.stdin))
        if not SETUP: print(json.dumps(result))
    except Exception as exc:
        import traceback
        trace=traceback.extract_tb(exc.__traceback__)
        detail=str(exc).splitlines()[:4] if CURRENT.startswith('load_') or CURRENT in ('adapter','move_to_cuda','denoise','decode','encode') else []
        progress('failed',at=CURRENT,reason=type(exc).__name__,detail=' '.join(detail)[:600],
                 line=[f.lineno for f in trace if Path(f.filename).name=='gpu_fit.py'][-1:],**metrics())
        if SETUP: raise
        print(json.dumps(dict(error=type(exc).__name__)))
