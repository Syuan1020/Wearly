"""A local regularized logistic ranker and seven-day planner."""
from collections import Counter
from datetime import date,timedelta
from itertools import combinations
from math import exp,sqrt
import re
from style_lab import features

def vector(attrs):
    keys={(i,a) for i,row in enumerate(attrs) for a in row}
    return keys|{(i,a,j,b) for (i,a),(j,b) in combinations(sorted(keys),2) if i!=j}

class Ranker:
    def __init__(self,state):
        self.weights=Counter()
        self.cache={}
        by={i['id']:i for i in state['items']}
        samples=[]
        for n,row in enumerate(state['logs'][:100]):
            attrs=row.get('features')
            if attrs is None:
                if not all(k in by for k in row['ids']): continue
                attrs=[features(by[k]) for k in row['ids']]
            x=vector(attrs)
            if x:
                samples.append((x,int(row['kind']!='不喜歡'),(.4 if row['kind']=='穿過' else 1)*.98**n))
        self.count=len(samples)
        self.active={y for _,y,_ in samples}=={0,1}
        if not self.active: return
        for _ in range(12):
            for x,y,w in reversed(samples):
                err=.32*w*(y-1/(1+exp(-self.logit(x))))/sqrt(len(x))
                for key in x: self.weights[key]=.995*self.weights[key]+err

    def logit(self,x):
        return sum(self.weights[k] for k in x)/sqrt(max(1,len(x)))

    def bonus(self,items):
        if not self.active: return 0
        ids=tuple(i['id'] for i in items)
        if ids not in self.cache:
            z=self.logit(vector([features(i) for i in items]))
            self.cache[ids]=min(1,self.count/12)*4*(2/(1+exp(-z))-1)
        return self.cache[ids]

def days(start):
    first=date.fromisoformat(start)
    return [str(first+timedelta(days=i)) for i in range(7)]


def rain_traits(description):
    needs_care = bool(re.search('拖地|麂皮|白鞋|不防水', description))
    waterproof = '防水' in description and '不防水' not in description
    return needs_care, waterproof


def weather_bonus(item, rainy, variable):
    if not rainy and not variable:
        return 0
    description = item['name'] + ' ' + item['tags']
    needs_care, waterproof = rain_traits(description) if rainy else (False, False)
    return 2 * waterproof - 3 * needs_care + int(variable and '襯衫' in description)


def plan(state,p,recommend):
    dates=days(p['start'])
    calendar=state.setdefault('calendar',{})
    by={i['id']:i for i in state['items'] if not i.get('catalog') and not i['wash']}
    if p['op']=='weekClear':
        for d in dates:
            if not calendar.get(d,{}).get('locked'): calendar.pop(d,None)
        return
    if len(p['rows'])!=7: raise ValueError()
    requested=set(dates if not p.get('only') else [p['only']])
    if not requested.issubset(dates): raise ValueError()
    old={d:calendar.get(d,{}) for d in dates}
    keep=set()
    for d,row in zip(dates,p['rows']):
        if d not in requested or old[d].get('locked'):
            keep.add(d)

    used=[tuple(old[d]['ids']) for d in dates if d in keep and old[d]]
    for d,row in zip(dates,p['rows']):
        if d in keep: continue
        temp=int(row['temp'])
        if not -30<=temp<=55: raise ValueError()
        q=row['q'].strip()[:150] or '休閒'
        forecast=row.get('forecast')
        hints=''
        if forecast is not None:
            if not isinstance(forecast,dict) or forecast.get('mean')!=temp: raise ValueError('氣溫與預報不一致')
            if forecast.get('city') not in ('桃園','台北','新竹','台中','高雄'): raise ValueError('城市不符')
            if not all(type(forecast.get(k))==int for k in ('low','high','mean')): raise ValueError('預報格式異常')
            if not -60<=forecast['low']<=temp<=forecast['high']<=65: raise ValueError('氣溫範圍異常')
            rain=forecast.get('rain')
            if rain is not None and (type(rain)!=int or not 0<=rain<=100): raise ValueError('降雨機率異常')
            if (rain or 0)>=50: hints+=' 雨天'
            if forecast['high']-forecast['low']>=8: hints+=' 溫差'
        options=recommend(state,dict(q=q+hints,temp=temp,count=6,locks={},demo=p.get('demo') is True,
                                     learn=p.get('learn') is True, rainy='雨天' in hints, variable='溫差' in hints))
        if 'error' in options: raise ValueError(d+' '+options['error'])
        previous=calendar.get(str(date.fromisoformat(d)-timedelta(days=1)),{}).get('ids',[])
        formal=re.search('面試|報告|上班|正式|簡報',q.replace('不要太正式',''))
        def cost(pair):
            rank,look=pair
            ids=tuple(look['ids'])
            penalty=0
            for k in ids:
                item=by[k]
                desc=item['name']+' '+item['tags']
                penalty-=weather_bonus(item, '雨天' in hints, '溫差' in hints)
                if formal:
                    penalty+=4*int('正式' not in desc)+18*int('短褲' in desc or '跑鞋' in desc)
                if temp<18 and '短褲' in desc or temp>=27 and '保暖' in desc:
                    penalty+=18
            return (penalty+rank+6*used.count(ids)+1.5*len(set(ids)&set(previous))
                    +.45*sum(len(set(ids)&set(other)) for other in used))
        candidates=list(enumerate(options['looks']))
        if p.get('only') and len(candidates)>1:
            candidates=[pair for pair in candidates if pair[1]['ids']!=old[d].get('ids')]
        _,choice=min(candidates,key=cost)
        ids=choice['ids']
        calendar[d]=dict(ids=ids,names=[by[k]['name'] for k in ids],q=q,temp=temp,
                         locked=False,forecast=forecast,why=choice['why'])
        used.append(tuple(ids))
