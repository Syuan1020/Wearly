"""Wearly photo pose. Downloads are restricted to explicit setup."""
import base64, io, json, math, os, sys, time
from pathlib import Path
ROOT=Path(__file__).resolve().parent
WEIGHTS=ROOT/'.venv-pose'/'weights'
SD='stable-diffusion-v1-5/stable-diffusion-v1-5'
CONTROL='lllyasviel/control_v11p_sd15_openpose'
ADAPTER='h94/IP-Adapter'
IP='ip-adapter-plus_sd15.safetensors'
FILES={
    'sd':(SD,['model_index.json','feature_extractor/preprocessor_config.json',
              'scheduler/scheduler_config.json','tokenizer/merges.txt','tokenizer/vocab.json',
              'tokenizer/tokenizer_config.json','tokenizer/special_tokens_map.json']+
             [f'{name}/config.json' for name in ['vae','text_encoder','unet','safety_checker']]+
             [f'{name}/diffusion_pytorch_model.fp16.safetensors' for name in ['vae','unet']]+
             [f'{name}/model.fp16.safetensors' for name in ['text_encoder','safety_checker']]),
    'control':(CONTROL,['config.json','diffusion_pytorch_model.fp16.safetensors']),
    'ip':(ADAPTER,['models/'+IP,'models/image_encoder/config.json','models/image_encoder/model.safetensors'])
}
EDGES=[(1,2),(1,5),(2,3),(3,4),(5,6),(6,7),(1,8),(8,9),(9,10),
       (1,11),(11,12),(12,13),(1,0),(0,14),(14,16),(0,15),(15,17)]
COLORS=[(255,0,0),(255,85,0),(255,170,0),(255,255,0),(170,255,0),(85,255,0),
        (0,255,0),(0,255,85),(0,255,170),(0,255,255),(0,170,255),(0,85,255),
        (0,0,255),(85,0,255),(170,0,255),(255,0,255),(255,0,170),(255,0,85)]
SAMPLE=[[256,72],[256,141],[188,141],[120,180],[55,215],[324,141],[392,180],[457,215],
        [223,330],[219,475],[214,623],[289,330],[293,475],[298,623],
        [243,63],[269,63],[226,72],[286,72]]

def validate(p):
    points=p.get('points')
    if not isinstance(points,list) or len(points)!=18: raise ValueError('points')
    for point in points:
        if not isinstance(point,list) or len(point)!=2: raise ValueError('point')
        for n,limit in zip(point,(512,704)):
            if type(n) not in (int,float) or not 0<=n<limit: raise ValueError('bounds')
    if any(math.dist(points[a],points[b])<4 for a,b in EDGES): raise ValueError('overlap')
    if type(p.get('seed')) is not int or not 0<=p['seed']<=2147483647: raise ValueError('seed')
    if p.get('strength') not in ('pose','balanced','look'): raise ValueError('strength')
    return points

def control_map(points):
    from PIL import Image,ImageDraw
    canvas=Image.new('RGB',(512,704))
    pen=ImageDraw.Draw(canvas)
    for i,(a,b) in enumerate(EDGES):
        pen.line([tuple(points[a]),tuple(points[b])],fill=tuple(round(.6*c) for c in COLORS[i]),width=8)
    for (x,y),color in zip(points,COLORS):
        pen.ellipse((x-4,y-4,x+4,y+4),fill=color)
    return canvas

def report(stage,**data):
    path=ROOT/'photo_pose_status.json'
    tmp=path.with_suffix('.tmp')
    tmp.write_text(json.dumps(dict(stage=stage,time=time.strftime('%Y-%m-%d %H:%M:%S'),**data)),encoding='utf8')
    tmp.replace(path)
    print(stage,file=sys.stderr,flush=True)

def run(setup):
    os.environ.update(HF_HUB_DISABLE_TELEMETRY='1',HF_HUB_DISABLE_IMPLICIT_TOKEN='1')
    if not setup: os.environ.update(HF_HUB_OFFLINE='1',TRANSFORMERS_OFFLINE='1',DIFFUSERS_OFFLINE='1')
    sys.path.append(str(ROOT/'.venv-ai'/'Lib'/'site-packages'))
    import torch
    from PIL import Image,ImageOps
    from diffusers import StableDiffusionControlNetPipeline,ControlNetModel,UniPCMultistepScheduler
    if not torch.cuda.is_available(): raise RuntimeError('CUDA')
    if setup:
        from huggingface_hub import hf_hub_download
        for folder,(repo,names) in FILES.items():
            for name in names:
                report('download',file=name)
                print(repo,name,file=sys.stderr)
                hf_hub_download(repo,name,local_dir=WEIGHTS/folder)
        p=dict(points=SAMPLE,seed=42,strength='balanced')
        ref=Image.new('RGB',(512,704),'gray')
    else:
        p=json.load(sys.stdin)
        import studio
        ref=studio.decode(p['photo'])
    skeleton=control_map(validate(p))
    reference=ImageOps.pad(ref,(512,512),color=(236,235,231))
    report('loading')
    torch.cuda.reset_peak_memory_stats()
    args=dict(torch_dtype=torch.float16,local_files_only=True,variant='fp16',use_safetensors=True)
    net=ControlNetModel.from_pretrained(str(WEIGHTS/'control'),**args)
    pipe=StableDiffusionControlNetPipeline.from_pretrained(str(WEIGHTS/'sd'),controlnet=net,**args)
    pipe.scheduler=UniPCMultistepScheduler.from_config(pipe.scheduler.config)
    pipe.load_ip_adapter(str(WEIGHTS/'ip'),subfolder='models',weight_name=IP,local_files_only=True)
    ip,control={'pose':(.53,1.22),'balanced':(.71,1.08),'look':(.88,.99)}[p['strength']]
    pipe.set_ip_adapter_scale(ip)
    pipe.enable_vae_slicing()
    pipe.enable_model_cpu_offload()
    pipe.set_progress_bar_config(disable=True)
    steps=2 if setup else 28
    report('denoising',steps=steps)
    with torch.inference_mode():
        output=pipe(prompt='a full length realistic fashion photograph of one fully clothed adult, same outfit, natural hands, shoes, soft daylight, neutral studio background',
            negative_prompt='nudity, underwear, child, group, duplicate person, cropped, extra limbs, extra fingers, illustration, distorted, blurry, text',
            image=skeleton,ip_adapter_image=reference,width=512,height=704,guidance_scale=6.5,
            controlnet_conditioning_scale=control,num_inference_steps=steps,
            generator=torch.Generator(device='cpu').manual_seed(p['seed']))
    stats=dict(steps=steps,device=torch.cuda.get_device_name(),peakMiB=round(torch.cuda.max_memory_allocated()/1048576,1),size=[512,704])
    if setup:
        report('setup_ok',**stats)
        (WEIGHTS/'ready').write_text('1')
        return
    if output.nsfw_content_detected and any(output.nsfw_content_detected):
        report('filtered')
        return dict(error='本機模型未回傳可用成品，請換一張完整著裝照。')
    im=output.images[0]
    if im.convert('L').getextrema()[1]<4: raise RuntimeError('empty')
    out=io.BytesIO()
    im.save(out,'PNG')
    report('done',**stats)
    return dict(image='data:image/png;base64,'+base64.b64encode(out.getvalue()).decode(),stats=stats)

if __name__=='__main__':
    setup=sys.argv[1:]==['--setup']
    try:
        result=run(setup)
        if not setup: print(json.dumps(result))
    except Exception as exc:
        kind=type(exc).__name__
        report('failed',error=kind)
        if setup: raise
        print(json.dumps(dict(error='顯存不足，請關閉其他 GPU 程式。' if kind=='OutOfMemoryError' else '姿勢生成失敗（'+kind+'），請檢查模型安裝和 GPU。')))