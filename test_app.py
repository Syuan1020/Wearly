import unittest, tempfile, json, io
from pathlib import Path
import app
from unittest.mock import patch

class Tests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        app.DB=Path(self.tmp.name)/'test.db'
        app.catalog.DB=Path(self.tmp.name)/'catalog.db'
        app.KEY=None
        self.p=dict(q='簡約 面試',demo=True,locks={},temp=24)
    def post(self,op,**args):
        b=json.dumps(dict(op=op,**args)).encode()
        h=object.__new__(app.Handler)
        h.path='/api'
        h.headers={'Host':app.HOST,'Content-Type':'application/json','Content-Length':str(len(b))}
        h.rfile=io.BytesIO(b)
        h.send=lambda data,status=200: (status,data)
        status,data=h.do_POST()
        self.assertEqual(status,200)
        return data
    def test_style_library(self):
        rows=self.post('listNotes')['rows']
        self.assertGreaterEqual(len(rows),28)
        self.assertIn('梅雨',app.notes('梅雨')[0]['keys'])
        root=Path(self.tmp.name)
        (root/'knowledge.json').write_text('[]')
        (root/'style_library.json').write_bytes((app.ROOT/'style_library.json').read_bytes())
        with patch.object(app,'ROOT',root):
            self.post('saveNote',tip='私人內容',keys='私人',source='')
            self.assertEqual(len(json.loads((root/'knowledge.json').read_text(encoding='utf8'))),1)
            self.assertEqual(len(self.post('listNotes')['rows']),25)

    def test_transfer(self):
        state=app.initial()
        for i,name in zip(state['items'],['黑色外套','白色上衣','White Shirt']):
            i.update(name=name,tags='')
        p=dict(self.p,q='')
        app.action(state,dict(op='log',kind='收藏',ids=['2','3','6']))
        state['items'].pop(2)
        def first(**kw):
            return app.recommend(state,{**p,**kw})['looks'][0]['ids'][0]
        self.assertEqual(first(),'1')
        self.assertEqual(first(learn=False),'0')
        self.assertEqual(first(locks={'上衣':'0'}),'0')
        self.assertEqual(first(q='不穿白'),'0')
        state['logs'][0]['kind']='不喜歡'
        self.assertEqual(first(),'0')
        self.assertLess(app.style_lab.affinity(app.style_lab.profile(state,app.SLOTS),state['items'][1]),0)

    def test_fit_consent(self):
        with patch.object(app,'ai') as send:
            for consent in (False,None,1,'yes'):
                with self.assertRaises(ValueError):
                    app.style_lab.evaluate(dict(consent=consent),send)
            send.assert_not_called()

    def test_fit_score(self):
        payload=dict(q='private query',temp=25,photo='private photo',consent=True)
        scores=dict(harmony=34,occasion=30,weather=24,why='配色',tip='鞋子',quality='遮擋',total=5)
        with patch.object(app,'KEY','fake'),patch('studio.decode') as decode,patch.object(app,'ai',return_value=scores) as send:
            decode.return_value.size=(480,640)
            self.assertEqual(self.post('fitScore',**payload)['total'],88)
            self.assertEqual(send.call_args.args[2],['private photo'])
            log=(app.DB.parent/'fit_score_status.json').read_text(encoding='utf8')
            self.assertNotIn('private',log)
            self.assertIn('88/100',log)
            for bad in (True,41,-1,2.5):
                send.return_value=dict(scores,harmony=bad)
                self.assertIn('error',self.post('fitScore',**payload))
            send.side_effect=app.HTTPError('url',429,'',{},None)
            self.assertIn('429',self.post('fitScore',**payload)['error'])
            self.assertEqual(send.call_count,6)

    def test_gallery(self):
        with patch('studio.decode') as decode,patch('studio.encode',return_value='thumbnail'):
            decode.return_value.size=(768,1024)
            a,b=[self.post('albumSave',photo='private'+k,label=k)['id'] for k in ('A','B')]
            rows=self.post('albumList')['rows']
            self.assertEqual([r['id'] for r in rows],[b,a])
            self.assertNotIn('private',str(rows))
            self.assertEqual(self.post('albumPhoto',id=a)['photo'],'privateA')
            score=dict(harmony=23,occasion=24,weather=22,why='OK',tip='change',quality='clear')
            decode.return_value.size=(480,640)
            with patch.object(app,'KEY','fixture'),patch.object(app,'ai',return_value=score) as send:
                args=dict(consent=True,albumId=a,q='test',temp=24)
                self.assertEqual(self.post('fitScore',**args)['total'],69)
                self.assertEqual(send.call_args.args[2],['data:image/jpeg;base64,thumbnail'])
                self.assertIn('69/100',self.post('fitStatus')['status'])
                send.side_effect=TimeoutError()
                self.assertIn('error',self.post('fitScore',**args))
            rows=self.post('albumList')['rows']
            self.assertEqual(rows[1]['rating']['total'],69)
            self.assertIsNone(rows[0]['rating'])
            self.post('albumDelete',id=a)
            self.assertEqual([r['id'] for r in self.post('albumList')['rows']],[b])

    def test_six(self):
        p={**self.p,'count':6}
        looks=self.post('plan',**p)['looks']
        self.assertEqual(len(set(tuple(l['ids']) for l in looks)),6)
        ratings=[dict(number=i,harmony=i,occasion=20,weather=20,why='ok',tip='tip') for i in range(1,7)]
        with patch.object(app,'KEY','fixture'),patch.object(app,'preview',return_value='test'),patch.object(app,'ai',return_value=dict(ratings=ratings)):
            result=self.post('plan',critic=True,**p)['looks']
            self.assertEqual([r['total'] for r in result],list(range(46,40,-1)))
            self.assertEqual(result[0]['ids'],looks[-1]['ids'])
        p['locks']=dict(zip(app.SLOTS,looks[0]['ids']))
        self.assertEqual(len(self.post('plan',**p)['looks']),1)

    def test_personal_ranker(self):
        state=app.initial()
        app.action(state,dict(op='log',kind='收藏',ids=['0','3','6']))
        self.assertFalse(app.personal.Ranker(state).active)
        app.action(state,dict(op='log',kind='不喜歡',ids=['2','5','8']))
        model=app.personal.Ranker(state)
        self.assertTrue(model.active)
        self.assertGreater(model.bonus(state['items'][::3]),model.bonus(state['items'][2::3]))
        self.assertIn('個人模型',app.recommend(state,self.p)['mode'])
        self.assertIsNone(app.recommend(state,dict(self.p,learn=False))['modelInfo'])

    def test_calendar(self):
        args=dict(start='2026-12-29',demo=True,learn=True,rows=[dict(q='上課',temp=24) for _ in range(7)])
        with patch.object(app,'ai') as ai:
            week=self.post('weekPlan',**args)['calendar']
            self.assertEqual(len(week),7)
            self.assertIn('2027-01-04',week)
            self.assertGreaterEqual(len({tuple(x['ids']) for x in week.values()}),3)
            d=args['start']
            self.post('weekLock',day=d,locked=True)
            args['rows'][0]['locked']=True
            other=self.post('weekPlan',only='2027-01-01',**args)['calendar']
            self.assertEqual(week[d]['ids'],other[d]['ids'])
            self.assertNotEqual(week['2027-01-01']['ids'],other['2027-01-01']['ids'])
            args['demo']=False
            self.assertIn('error',self.post('weekPlan',**args))
            self.assertEqual(list(self.post('weekClear',**args)['calendar']),[d])
            ai.assert_not_called()

    def test_skirt_and_batch(self):
        import clothing_mask
        spans=clothing_mask.skirt_spans([[0]*4+[1,0,0,1]+[0]*4 for _ in range(10)])
        self.assertEqual(spans,[(y,2,10) for y in range(5)])
        with patch('studio.decode') as decode:
            decode.return_value.size=(768,1024)
            result=self.post('albumSave',photo='private',label='x',batch='a'*32,position=2,batchSize=3,ids=['a','b'],pairId='x')
            self.assertEqual(self.post('albumList')['rows'][0]['meta']['position'],2)
            self.post('albumDelete',id=result['id'])
            self.assertEqual(self.post('albumList')['rows'],[])

    def test_shape_check(self):
        import clothing_mask as m
        self.assertEqual(m.compare_shape('黑色裙子',10,130,1000)['state'],'mismatch')
        self.assertEqual(m.compare_shape('長褲',10,130,1000)['state'],'match')
        self.assertEqual(m.compare_shape('長褲',1,2,1000)['state'],'unknown')
        self.assertEqual(m.compare_shape('長褲',60,55,1000)['state'],'unknown')
        with patch('clothing_mask.check_result',return_value={'state':'match'}) as check,patch.object(app,'ai') as cloud:
            self.assertEqual(self.post('shapeCheck',photo='frame',label='長褲')['state'],'match')
            check.assert_called_once_with('frame','長褲')
            cloud.assert_not_called()

    def test_forecast_week(self):
        f=dict(city='桃園',low=17,high=27,mean=21,rain=65)
        p=dict(start='2027-01-01',demo=True,rows=[dict(q='上課',temp=21,forecast=f) for _ in range(7)])
        result=self.post('weekPlan',**p)['calendar']
        self.assertEqual(result[p['start']]['forecast'],f)
        self.post('weekLock',day=p['start'],locked=True)
        f['rain']=None
        result=self.post('weekPlan',**p)['calendar']
        self.assertEqual(result[p['start']]['forecast']['rain'],65)
        self.assertIsNone(result['2027-01-02']['forecast']['rain'])
        f['rain']=145
        self.assertIn('error',self.post('weekPlan',**p))

    def test_today_weather_ranks_and_explains_each_outfit(self):
        def add(name, slot, tags=''):
            return self.post('add',name=name,slot=slot,tags=tags,photo='data:image/jpeg;base64,AA==')['items'][0]['id']

        shirt=add('藍襯衫','上衣','微涼')
        shorts=add('白短褲','下身','炎熱')
        waterproof=add('黑色步行鞋','鞋子','防水')
        suede=add('麂皮鞋','鞋子','不防水')
        params=dict(q='',temp=24,demo=False,locks={},learn=False)
        dry=self.post('plan',**params)['looks'][0]
        self.assertEqual(dry['ids'],[shirt,shorts,suede])
        self.assertIn('藍襯衫',dry['weatherWhy'])
        self.assertNotIn('可能下雨',dry['weatherWhy'])
        self.assertEqual(dry['weatherDisplay'],dict(temp=24,climate='微涼',notes=['「藍襯衫」符合「微涼」標記。']))
        plan=self.post('plan',**params,rainy=True,variable=True)
        wet=plan['looks'][0]
        self.assertEqual(wet['ids'],[shirt,shorts,waterproof])
        self.assertIn('黑色步行鞋」有防水標記',wet['weatherWhy'])
        self.assertIn('早晚溫差大',wet['weatherWhy'])
        self.assertEqual(len(wet['weatherDisplay']['notes']),3)
        swapped=self.post('weatherReason',ids=[shirt,shorts,suede],**plan['weather'])
        self.assertIn('「麂皮鞋」遇雨時可以考慮替換。',swapped['weatherDisplay']['notes'])
        self.assertNotIn('黑色步行鞋',swapped['weatherWhy'])
        cold=self.post('weatherReason',ids=[shirt,shorts,suede],temp=15)['weatherWhy']
        self.assertIn('15°C · 寒冷',cold)
        self.assertIn('低溫時可換長下身',cold)

    def test_weather_picks_optional_outerwear_from_the_closet(self):
        def add_jacket(name, tags):
            return self.post('add', name=name, slot='外套', tags=tags,
                             photo='data:image/jpeg;base64,AA==')['items'][0]['id']

        light = add_jacket('米色外套', '薄款 防潑水')
        warm = add_jacket('灰色刷毛外套', '保暖')

        def first(**overrides):
            return self.post('plan', **dict(self.p, **overrides))['looks'][0]

        self.assertEqual(len(first(temp=29)['ids']), 3)
        self.assertEqual(first(temp=22)['ids'][-1], light)
        variable = first(temp=26, variable=True, rainy=True)
        self.assertEqual(variable['ids'][-1], light)
        self.assertIn('早晚溫差大，可帶上「米色外套」', variable['weatherWhy'])
        self.assertIn('有防潑水標記', variable['weatherWhy'])
        self.assertEqual(first(temp=14)['ids'][-1], warm)
        self.assertEqual(len(first(temp=22, q='不穿外套')['ids']), 3)
        self.assertEqual(first(temp=29, locks={'外套': light})['ids'][-1], light)
        self.post('wash', id=light)
        self.assertEqual(len(first(temp=26, variable=True)['ids']), 3)
        self.assertIn('解除鎖定', self.post('plan', **dict(self.p, locks={'外套': light}))['error'])

    def test_outerwear_outfits_save_and_replay_independently(self):
        jacket = self.post('add', name='灰色薄外套', slot='外套', tags='薄款',
                           photo='data:image/jpeg;base64,AA==')['items'][0]['id']
        basic = ['0', '3', '6']
        layered = [*basic, jacket]
        self.post('log', kind='收藏', ids=basic)
        self.post('log', kind='收藏', ids=layered)
        self.assertEqual([i['id'] for i in self.post('favoriteLook', ids=layered)['items']], layered)
        self.assertIn('灰色薄外套', self.post('weatherReason', ids=layered, temp=22)['weatherWhy'])

        forecast = dict(city='桃園', low=20, high=31, mean=26, rain=35)
        week = self.post('weekPlan', start='2027-01-01', demo=True,
                         rows=[dict(q='上課', temp=26, forecast=forecast) for _ in range(7)])['calendar']
        self.assertTrue(all(entry['ids'][-1] == jacket for entry in week.values()))
        self.post('wash', id=jacket)
        self.assertIn('送洗', self.post('favoriteLook', ids=layered)['error'])
        state = self.post('unfavorite', ids=layered)
        self.assertEqual([row['ids'] for row in state['logs']], [basic])
        self.assertEqual([i['id'] for i in self.post('favoriteLook', ids=basic)['items']], basic)

    def test_portrait(self):
        import portrait
        rows=[[0]*80 for _ in range(100)]
        for y in range(5,95):
            width,label=(5,11) if y<18 else (12,4) if y<43 else (10,6) if y<90 else (8,9)
            rows[y][40-width:40+width]=[label]*(2*width)
        profile=portrait.outline(rows)
        self.assertEqual(profile['hip'],38)
        self.assertEqual(profile['lower'],[40,20])
        self.assertEqual(len(profile['lines']),90)
        with self.assertRaises(ValueError): portrait.outline(rows[:70])
        with patch.object(portrait.studio,'decode'),patch.object(portrait.clothing_mask,'predict') as predict,patch.object(app,'ai') as ai:
            predict.return_value.tolist.return_value=rows
            self.assertEqual(self.post('portrait',photo='test'),dict(profile=profile))
            ai.assert_not_called()

    def test_local_tag(self):
        import portrait
        self.assertEqual(portrait.color([10,10,10]),'黑色')
        self.assertEqual(portrait.color([240,240,240]),'白色')
        self.assertEqual(portrait.color([20,60,190]),'藍色')
        with patch.object(portrait,'recognize',side_effect=ImportError()),patch.object(app,'ai') as cloud:
            self.assertIn('error',self.post('localTag',photo='test'))
            cloud.assert_not_called()

    def test_mask_api(self):
        import clothing_mask as m
        root=patch.object(m.studio,'ROOT',Path(self.tmp.name))
        root.start()
        self.addCleanup(root.stop)
        from unittest.mock import Mock
        with patch.object(m.studio,'decode',return_value=Mock(size=(768,1024))),patch.object(m,'predict') as pred,patch.object(m,'build_mask') as build,patch.object(m.studio,'encode',return_value='test'),patch.object(app,'ai') as cloud:
            self.assertIn('error',self.post('autoMask',slot='鞋子',person='local'))
            pred.assert_not_called()
            self.assertEqual(self.post('autoMask',slot='上衣',person='local')['mask'],'data:image/png;base64,test')
            log=json.loads((m.studio.ROOT/'mask_top_status.json').read_text(encoding='utf8'))
            self.assertTrue(log['ok'])
            self.assertNotIn('mask',log)
            build.return_value=None
            self.assertIn('error',self.post('autoMask',slot='下身',person='local'))
            self.assertFalse(json.loads((m.studio.ROOT/'mask_bottom_status.json').read_text(encoding='utf8'))['ok'])
            pred.side_effect=FileNotFoundError()
            self.assertIn('setup_mask',self.post('autoMask',slot='下身',person='local')['error'])
            cloud.assert_not_called()

    def test_separate_gpu_records(self):
        import gpu_fit as g
        with patch.object(g,'ROOT',Path(self.tmp.name)),patch.object(g.sys,'argv',['gpu_fit.py']):
            g.progress('done',steps=32)
            with patch.object(g.sys,'argv',['gpu_fit.py','--verify']):
                g.progress('setup_ok',steps=24)
            self.assertEqual(json.loads((g.ROOT/'gpu_fit_status.json').read_text())['steps'],32)
            self.assertEqual(json.loads((g.ROOT/'gpu_verify_status.json').read_text())['steps'],24)

    def test_hd(self):
        import gpu_fit as g
        for mode,(size,steps) in g.MODES.items():
            self.assertTrue(all(n%32==0 for n in size))
            if mode in ('hd','full'):
                self.assertTrue(all(n%64==0 for n in size))
            self.assertEqual(size[0]*4,size[1]*3)
        self.assertEqual(g.MODES['full'],((768,1024),32))
        with patch.object(g,'ROOT',Path(self.tmp.name)),patch.object(g.sys,'argv',['gpu_fit.py','--verify-hd']):
            g.progress('setup_ok',steps=32)
            self.assertTrue((g.ROOT/'gpu_hd_status.json').exists())
            self.assertFalse((g.ROOT/'gpu_verify_status.json').exists())

    def test_pair_record(self):
        with patch.object(app,'ROOT',Path(self.tmp.name)):
            path=app.ROOT/'gpu_pair_status.json'
            token='a'*32
            for slot in ('下身','上衣'):
                p=dict(pair=token,op='autoMask',slot=slot,person='private-data')
                app.record_pair(p,{'mask':'private-data'})
                p['op']='localVton'
                r=dict(image='private-data',stats=dict(steps=32,size=[768,1024],peakMB=3651,reservedMiB=4632))
                app.record_pair(dict(p,pair='b'*32),r)
                app.record_pair(p,r)
                info=json.loads(path.read_text(encoding='utf8'))
                self.assertEqual(info['stage'],'partial' if slot=='下身' else 'done')
            self.assertEqual(len(info['events']),4)
            self.assertNotIn('private-data',str(info))
            self.assertEqual(info['events'][1]['peakMB'],3651)
            app.record_pair(dict(pair='c'*32,op='autoMask',slot='下身'),dict(error='missing'))
            self.assertEqual(json.loads(path.read_text(encoding='utf8'))['stage'],'failed')

    def test_local_gpu(self):
        import subprocess
        payload=dict(person='person',mask='mask',cloth='shirt',quality='eco')
        with patch.object(Path,'is_file',return_value=True),patch.object(app,'ai') as ai,patch('subprocess.run') as run:
            run.return_value.stdout=b'{"image":"data:image/png;base64,AA=="}'
            self.assertIn('image', self.post('localVton',**payload))
            self.assertEqual(payload,json.loads(run.call_args.kwargs['input']))
            self.assertNotIn('person',str(run.call_args.args))
            run.return_value.stdout=b'{"error":"OutOfMemoryError"}'
            self.assertIn('顯存', self.post('localVton',**payload)['error'])
            run.side_effect=subprocess.TimeoutExpired('worker',600)
            self.assertIn('10', self.post('localVton',**payload)['error'])
            self.assertFalse(app.GPU_JOB.locked())
            ai.assert_not_called()

    def test_gpu_not_installed(self):
        with patch.object(Path,'is_file',return_value=False),patch('subprocess.run') as run:
            self.assertIn('install_gpu.bat',self.post('localVton')['error'])
            run.assert_not_called()

    def test_studio_local(self):
        import studio
        with patch.object(studio,'ROOT',Path(self.tmp.name)),patch.object(studio,'urlopen') as send,patch.object(studio,'decode',return_value='pixels'),patch.object(studio,'cut',return_value='rgba') as cut,patch.object(studio,'encode',return_value='example'):
            self.assertEqual(self.post('deepCut',photo='local')['image'],'data:image/png;base64,example')
            cut.side_effect=ImportError()
            self.assertIn('install_cut',self.post('deepCut',photo='local')['error'])
            send.assert_not_called()
            log=(studio.ROOT/'deepCut_status.json').read_text(encoding='utf8')
            self.assertNotIn('example',log)
            self.assertFalse(json.loads(log)['ok'])

    def test_studio_consent(self):
        import studio
        with patch.object(studio,'urlopen') as send:
            with self.assertRaises(ValueError):
                studio.handle(dict(op='realFit',consent=False),'fixture')
            with self.assertRaises(ValueError):
                studio.render('fixture',[],'1',False)
            send.assert_not_called()

    def test_quota_hint(self):
        import studio
        def hint(tags):
            raw=json.dumps({'error':{'details':tags,'message':'sensitive'}}).encode()
            return studio.quota_hint(app.HTTPError('https://example.org',429,'quota',{},io.BytesIO(raw)))
        self.assertIn('免費層',hint([{'violations':[{'quotaId':'PerDayFreeTier'}]},{'retryDelay':'3s'}]))
        self.assertIn('每日',hint([{'violations':[{'quotaId':'PerDay'}]}]))
        self.assertIn('13 秒',hint([{'retryDelay':'12.3s'}]))
        self.assertIn('上限為 0',hint([{'violations':[{'quotaValue':'0'}]}]))
        self.assertNotIn('sensitive',hint([]))

    def test_studio_generate(self):
        import studio
        from unittest.mock import MagicMock
        payload={'candidates':[{'content':{'parts':[{'inlineData':{'mimeType':'image/png','data':'AQID'}}]}}]}
        pil=MagicMock()
        pil.Image.open.return_value.__enter__.return_value.size=(768,1024)
        with patch.dict('sys.modules',{'PIL':pil}),patch.object(studio,'ROOT',Path(self.tmp.name)),patch.object(app,'KEY','fixture'),patch.object(studio,'decode'),patch.object(studio,'encode',return_value='AQID'),patch.object(studio,'urlopen',return_value=io.BytesIO(json.dumps(payload).encode())) as send:
            data=dict(photos=['a','b','c'],shape='1',tuck=False,consent=True)
            self.assertIn('image',self.post('realFit',**data))
            req=send.call_args.args[0]
            self.assertNotIn('fixture',req.full_url)
            self.assertEqual(len(json.loads(req.data)['contents'][0]['parts']),4)
            send.side_effect=app.HTTPError('https://example.org',429,'quota',{},None)
            self.assertIn('429',self.post('realFit',**data)['error'])
            self.assertEqual(send.call_count,2)

    def test_critic(self):
        self.p['locks']={'上衣':'0'}
        base=self.post('plan',**self.p)
        ratings=[dict(number=i,harmony=10*i,occasion=25,weather=20,why='原因',tip='建議') for i in range(1,4)]
        with patch.object(app,'KEY','fixture'),patch.object(app,'preview',side_effect=lambda i:i['id']),patch.object(app,'ai',return_value={'ratings':ratings}) as ai:
            self.post('plan',**self.p)
            ai.assert_not_called()
            result=self.post('plan',critic=True,**self.p)
            self.assertEqual([l['total'] for l in result['looks']],[75,65,55])
            self.assertEqual(result['looks'][0]['ids'],base['looks'][2]['ids'])
            pics=ai.call_args.args[2]
            self.assertEqual(pics.count('0'),1)
            self.assertEqual(len(set(pics)),len(pics))
            for bad in (ratings[:2],ratings[:2]+ratings[:1],[dict(ratings[0],weather=26)]+ratings[1:]):
                ai.return_value={'ratings':bad}
                self.assertEqual(self.post('plan',critic=True,**self.p)['looks'],base['looks'])
            ai.side_effect=TimeoutError()
            self.assertEqual(self.post('plan',critic=True,**self.p)['looks'],base['looks'])

    def test_critic_transport(self):
        ratings=[dict(number=n,harmony=35,occasion=20,weather=10,why='理由',tip='微調') for n in (1,2,3)]
        resp={'candidates':[{'finishReason':'STOP','content':{'parts':[{'text':json.dumps(dict(ratings=ratings))}]}}]}
        with patch.object(app,'KEY','fixture'),patch.object(app,'preview',return_value='data:image/jpeg;base64,AA=='),patch.object(app,'urlopen',return_value=io.BytesIO(json.dumps(resp).encode())) as send:
            self.assertIn('尚無',self.post('criticStatus')['status'])
            result=self.post('plan',critic=True,**self.p)
            self.assertEqual(result['looks'][0]['total'],65)
            payload=json.loads(send.call_args.args[0].data)
            self.assertEqual(payload['generationConfig']['responseJsonSchema']['properties']['ratings']['minItems'],3)
            self.assertIn('驗證通過',self.post('criticStatus')['status'])
            send.side_effect=app.HTTPError('https://example.org',429,'private detail',{},None)
            fail=self.post('plan',critic=True,**self.p)
            self.assertIn('429',fail['mode'])
            self.assertNotIn('total',fail['looks'][0])
            self.assertIn('429',self.post('criticStatus')['status'])
            log=app.DB.with_name('critic_status.json').read_text(encoding='utf8')
            for private in ('fixture','private detail','AA==',self.p['q']):
                self.assertNotIn(private,log)
            self.assertEqual(send.call_count,2)

    def test_explore(self):
        from contextlib import closing
        with closing(app.catalog.connect()) as db,db:
            for n,slot in enumerate(app.SLOTS):
                for j in range(3):
                    db.execute('insert into products values(?,?,?,?,?,?,?)',(f'hm{n}{j}','sample',slot,'',b'photo','fixture',b''))
        r=self.post('plan',explore=True,**self.p)
        ids=r['looks'][0]['ids']
        self.assertTrue(all(k.startswith('hm') for k in ids))
        self.assertEqual(len(r['products']),9)
        s=self.post('log',kind='收藏',ids=ids)
        self.assertFalse(any(i.get('catalog') for i in s['items']))
        self.assertEqual([i['id'] for i in self.post('favoriteLook',ids=ids)['items']],ids)
        self.p['locks']={'鞋子':ids[2]}
        r=self.post('plan',**self.p)
        self.assertTrue(all(l['ids'][2]==ids[2] for l in r['looks']))
        self.assertEqual(r['products'][0]['likes'],1)

    def test_formal(self):
        r=self.post('plan',**self.p)
        self.assertEqual(r['looks'][0]['ids'],['0','3','6'])
        self.assertTrue(r['notes'])
    def test_catalog(self):
        from contextlib import closing
        with closing(app.catalog.connect()) as db, db:
            for n in range(14):
                db.execute('insert into products values(?,?,?,?,?,?,?)',
                    ('hm'+str(n),'Blue blouse','上衣','藍色 Blue',b'photo','fixture',b''))
        with patch.object(app.vision,'available',return_value=False):
            self.assertEqual(len(self.post('catalog',text='Blue')['items']),12)
            self.assertEqual(len(self.post('catalog',offset=12)['items']),2)
            self.assertEqual(self.post('catalog',slot='鞋子')['count'],0)
            self.post('trial',id='hm0')
            self.assertNotIn('hm0',self.post('search',text='Blue')['ids'])
            self.assertTrue(all('hm0' not in l['ids'] for l in self.post('plan',**self.p)['looks']))
            self.p['locks']={'上衣':'hm0'}
            r=self.post('plan',**self.p)
            self.assertTrue(all(l['ids'][0]=='hm0' for l in r['looks']))
            saved=self.post('log',ids=r['looks'][0]['ids'],kind='收藏')
            with self.assertRaises(ValueError):
                app.action(saved,dict(op='log',ids=r['looks'][0]['ids'],kind='穿過'))
    def test_categories(self):
        row=dict(article_id='123456789',product_group_name='Shoes',product_type_name='Sneakers',index_group_name='Menswear')
        result=list(app.catalog.candidates([row,dict(row,index_group_name='Baby/Children'),dict(row,article_id='../bad')]))
        self.assertEqual(len(result),1)
        self.assertEqual(result[0][:3],('0123456789','Sneakers','鞋子'))
    def test_retrieval(self):
        rows=[dict(keys=['日常'],tip='皮鞋與西裝'),dict(keys=['外出'],tip='雨天選擇防水外套')]
        self.assertEqual(app.retrieval.retrieve('我要防水',rows),rows[1:])
        self.assertEqual(app.retrieval.retrieve('跑步',rows),[])
    def test_notes(self):
        root=Path(self.tmp.name)
        (root/'knowledge.json').write_text('[]',encoding='utf8')
        with patch.object(app,'ROOT',root),patch.object(app,'KEY','dummy'),patch.object(app,'ai',return_value=dict(keys=['雨天'],tip='穿防水鞋')):
            self.post('extractNote',body='測試文章')
            self.assertEqual(self.post('listNotes')['rows'],[])
            for _ in range(2):
                self.post('saveNote',keys='雨天、通勤',tip='穿防水鞋',source='筆記')
            self.assertEqual(len(app.notes('雨天')),1)
    def test_visual_plan(self):
        with patch.object(app.vision,'rank',return_value=['2','1','0','4','5','3','8','6','7']) as rank:
            r=self.post('plan',q='寬鬆',locks={},demo=True,temp=24,visual=True)
            self.assertIn('FashionCLIP',r['mode'])
            self.assertEqual(rank.call_args.args[1],'oversized')
            self.assertEqual(r['looks'][0]['ids'],['0','4','8'])
    def test_restrictions(self):
        self.post('wash',id='6')
        with patch.object(app.vision,'rank',side_effect=RuntimeError()) as rank:
            r=self.post('plan',q='簡約，不穿短褲',locks={'上衣':'1'},demo=True,temp=20,visual=True)
            self.assertEqual({i['id'] for i in rank.call_args.args[0]},{'1','3','4','7','8'})
            self.assertIn('無法使用',r['mode'])
    def test_check_key(self):
        with patch.object(app,'KEY','dummy'),patch.object(app,'ai',return_value={'ok':True}):
            self.assertIn('連線成功',self.post('checkGemini')['status'])
    def test_quota(self):
        err=app.HTTPError('https://example.org',429,'quota',{},None)
        with patch.object(app,'KEY','dummy'),patch.object(app,'ai',side_effect=err):
            self.assertIn('429',self.post('checkGemini')['status'])
    def test_no_key(self):
        self.assertIn('未設定',self.post('checkGemini')['status'])
    def test_single_server(self):
        with app.LocalServer(('127.0.0.1',0),app.Handler) as server:
            with self.assertRaises(OSError):
                with app.ThreadingHTTPServer(server.server_address,app.Handler): pass
    def test_gemini(self):
        response={'candidates':[{'content':{'parts':[{'text':'{"review":"ok"}'}]}}]}
        with patch.object(app,'KEY','dummy'),patch.object(app,'urlopen',return_value=io.BytesIO(json.dumps(response).encode())) as send:
            result=app.ai('system','test',['data:image/jpeg;base64,AA=='])
            req=send.call_args.args[0]
            self.assertEqual(result['review'],'ok')
            self.assertEqual(req.get_header('X-goog-api-key'),'dummy')
            self.assertNotIn('dummy',req.full_url)
            self.assertEqual(json.loads(req.data)['contents'][0]['parts'][1]['inlineData']['data'],'AA==')
    def test_search(self):
        with patch.object(app.vision,'available',return_value=False):
            self.assertEqual(self.post('search',text='襯衫')['ids'],['0'])
            self.assertEqual(set(self.post('search',ref='0')['ids']),{'1','2'})
    def test_vision(self):
        with patch.object(app.vision,'available',return_value=True),patch.object(app.vision,'rank',return_value=['7','6']) as rank:
            self.assertEqual(self.post('search',text='white shoes')['ids'],['7','6'])
            rank.side_effect=RuntimeError()
            self.assertEqual(self.post('search',text='跑鞋')['ids'],['8'])
    def test_locks(self):
        self.p['locks']={'上衣':'1'}
        self.assertTrue(all(l['ids'][0]=='1' for l in self.post('plan',**self.p)['looks']))
        self.post('wash',id='1')
        self.assertIn('error',self.post('plan',**self.p))
    def test_memory(self):
        self.post('memory',value='不穿黑色')
        self.assertTrue(all('6' not in l['ids'] for l in self.post('plan',**self.p)['looks']))
    def test_personal(self):
        self.p['demo']=False
        self.assertIn('error',self.post('plan',**self.p))
        for slot in app.SLOTS:
            self.post('add',name='我的'+slot,slot=slot,tags='休閒',photo='data:image/jpeg;base64,AA==')
        ids=self.post('plan',**self.p)['looks'][0]['ids']
        s=self.post('log',ids=ids,kind='收藏')
        self.assertEqual(s['logs'][0]['ids'],ids)
        self.post('delete',id=ids[0])
        self.assertIn('error',self.post('plan',**self.p))

    def test_edit_owned_item_and_replay_favorite(self):
        original='data:image/jpeg;base64,AA=='
        replacement='data:image/jpeg;base64,AQ=='
        item=self.post('add',name='舊白襯衫',slot='上衣',tags='正式',photo=original)['items'][0]
        key=item['id']
        ids=[key,'3','6']
        self.post('log',ids=ids,kind='收藏')
        self.post('wash',id=key)
        edited=self.post('editItem',id=key,name='新白襯衫',slot='上衣',tags='簡約')
        self.assertEqual(edited['items'][0],dict(item,name='新白襯衫',tags='簡約',wash=True,likes=1))
        self.assertEqual(edited['logs'][0]['names'][0],'舊白襯衫')
        self.assertIn('送洗',self.post('favoriteLook',ids=ids)['error'])
        self.post('wash',id=key)
        self.post('editItem',id=key,name='新白襯衫',slot='上衣',tags='簡約',photo=replacement)
        replay=self.post('favoriteLook',ids=ids)['items']
        self.assertEqual((replay[0]['id'],replay[0]['name'],replay[0]['photo']),(key,'新白襯衫',replacement))
        self.post('editItem',id=key,name='新白襯衫',slot='下身',tags='簡約')
        self.assertIn('分類',self.post('favoriteLook',ids=ids)['error'])
        self.post('delete',id=key)
        self.assertIn('已移除',self.post('favoriteLook',ids=ids)['error'])
        self.assertFalse(self.post('unfavorite',ids=ids)['logs'])

    def test_wardrobe_cut_photo_preserves_and_replaces_original(self):
        import base64
        import struct
        import zlib

        def chunk(name, data):
            return struct.pack('>I', len(data)) + name + data + struct.pack('>I', zlib.crc32(name + data))

        png = (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', 1, 1, 8, 6, 0, 0, 0))
               + chunk(b'IDAT', zlib.compress(b'\x00\xff\x00\x00\x00')) + chunk(b'IEND', b''))
        cut = 'data:image/png;base64,' + base64.b64encode(png).decode('ascii')
        original = 'data:image/jpeg;base64,AA=='
        fields = dict(name='白襯衫', slot='上衣', tags='正式')
        created = self.post('add', **fields, photo=original, cutPhoto=cut)['items'][0]
        key = created['id']
        self.assertEqual((created['photo'], created['cutPhoto']), (original, cut))
        self.assertEqual(created['cutVersion'], 2)
        edited = self.post('editItem', id=key, **fields)['items'][0]
        self.assertEqual(edited['cutPhoto'], cut)
        cleared = self.post('editItem', id=key, **fields, cutPhoto='')['items'][0]
        self.assertNotIn('cutPhoto', cleared)
        self.assertNotIn('cutVersion', cleared)
        self.assertEqual(cleared['photo'], original)
        self.post('editItem', id=key, **fields, cutPhoto=cut)
        replacement = 'data:image/jpeg;base64,AQ=='
        replaced = self.post('editItem', id=key, **fields, photo=replacement)['items'][0]
        self.assertEqual(replaced['photo'], replacement)
        self.assertNotIn('cutPhoto', replaced)
        self.assertNotIn('cutVersion', replaced)

    def test_cancel_favorite_replays_remaining_bounded_feedback(self):
        ids=['0','3','6']
        self.post('log',ids=ids,kind='收藏')
        state=self.post('log',ids=ids,kind='收藏')
        self.assertEqual(len(state['logs']),1)
        # Simulate a duplicate created by the previous version.
        state['logs'].append(dict(state['logs'][0]))
        for i in (state['items'][0],state['items'][3],state['items'][6]):
            i['likes']=2
        for other in (['0','3','7'],['0','3','8'],['0','4','6'],['0','4','7']):
            app.action(state,dict(op='log',ids=other,kind='收藏'))
        app.action(state,dict(op='log',ids=['0','3','6'],kind='不喜歡'))
        app.action(state,dict(op='log',ids=ids,kind='穿過'))
        self.assertEqual(state['items'][0]['likes'],3)
        app.action(state,dict(op='unfavorite',ids=ids))
        self.assertEqual(state['items'][0]['likes'],3)
        self.assertEqual(state['items'][3]['likes'],1)
        self.assertEqual([row['kind'] for row in state['logs'] if row['ids']==ids],['穿過','不喜歡'])
        self.assertEqual(sum(row['kind']=='收藏' for row in state['logs']),4)
        self.assertIn('已取消',app.favorite_look(state,ids)['error'])

    def test_record_worn_outfit_once_per_day_from_manual_or_favorites(self):
        from datetime import date

        jacket = self.post('add', name='米色薄外套', slot='外套', tags='薄款',
                           photo='data:image/jpeg;base64,AA==')['items'][0]['id']
        ids = ['0', '3', '6', jacket]
        with patch.object(app, 'date') as calendar:
            calendar.today.return_value = date(2027, 1, 2)
            manual = self.post('log', kind='穿過', ids=ids)
            self.assertEqual([(row['kind'], row['ids']) for row in manual['logs']], [('穿過', ids)])
            self.assertEqual(manual['logs'][0]['names'][-1], '米色薄外套')

            self.post('log', kind='收藏', ids=ids)
            duplicate = self.post('log', kind='穿過', ids=ids, requireFavorite=True)
            self.assertEqual(sum(row['kind'] == '穿過' for row in duplicate['logs']), 1)

            calendar.today.return_value = date(2027, 1, 3)
            later = self.post('log', kind='穿過', ids=ids, requireFavorite=True)
            self.assertEqual([row['day'] for row in later['logs'] if row['kind'] == '穿過'],
                             ['2027-01-03', '2027-01-02'])
            self.assertTrue(all(row['ids'] == ids for row in later['logs']))

    def test_record_worn_favorite_checks_availability(self):
        ids = ['0', '3', '6']
        self.post('log', kind='收藏', ids=ids)
        self.post('wash', id='3')
        self.assertIn('正在送洗', self.post('log', kind='穿過', ids=ids, requireFavorite=True)['error'])
        self.post('wash', id='3')
        self.post('unfavorite', ids=ids)
        self.assertIn('已取消收藏', self.post('log', kind='穿過', ids=ids, requireFavorite=True)['error'])
        self.assertFalse(self.post('memory', value='')['logs'])

    def test_ai_fallback(self):
        from unittest.mock import patch
        with patch.object(app,'KEY','dummy'),patch.object(app,'ai',side_effect=TimeoutError):
            self.assertIn('無法',self.post('plan',cloud=True,**self.p)['mode'])

if __name__=='__main__': unittest.main()
