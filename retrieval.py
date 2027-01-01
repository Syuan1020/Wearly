"""Local lexical RAG for Chinese styling notes."""
from collections import Counter
import math,re

def tokens(text):
    for w in re.findall('[一-鿿]+|[a-z0-9]+',text.lower()):
        if w.isascii() or len(w)==1: yield w
        else:
            for j in range(len(w)-1): yield w[j:j+2]

def retrieve(q,rows):
    docs=[Counter(tokens(' '.join(n['keys']*2+[n['tip']]))) for n in rows]
    if not docs: return []
    avg=max(1,sum(sum(d.values()) for d in docs)/len(docs))
    df=Counter(k for doc in docs for k in doc)
    terms=set(tokens(q))
    ranked=[]
    for row,doc in zip(rows,docs):
        length=sum(doc.values())
        score=sum(math.log(1+(len(rows)-df[t]+.5)/(df[t]+.5))*doc[t]*2.2/(doc[t]+1.2*(.25+.75*length/avg)) for t in terms if doc[t])
        score+=sum(2 for k in row['keys'] if k and k.lower() in q.lower())
        if score: ranked.append((score,row))
    return [row for _,row in sorted(ranked,key=lambda x:-x[0])[:3]]
