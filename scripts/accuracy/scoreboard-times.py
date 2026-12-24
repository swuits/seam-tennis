"""
Time every charted point from the broadcast scoreboard.

  python3 scoreboard-times.py expected.json ocr.tsv TOPNAME BOTTOMNAME > truth-times.json

expected.json: the score after each point ({top: [...], bot: [...]} per point, sets then games
then points, as the scoreboard shows them). ocr.tsv: output of scoreboard-ocr.swift on one crop of
the score box per second. Text recognition often drops a "0" or a digit, so a reading matches a
score when its numbers are an in-order subset of it, and does not also fit the previous score.
Points whose score was never on screen get null.
"""
import json, re, sys
exp=json.load(open(sys.argv[1]))
rows=[l.rstrip('\n').split('\t') for l in open(sys.argv[2])]
TOP, BOT = sys.argv[3].upper(), sys.argv[4].upper()
def toks(txt):
    if TOP not in txt or BOT not in txt: return None
    top=[];bot=[]
    for tok in txt.split(' ; '):
        s,pos=tok.rsplit('@',1); x,y=map(float,pos.split(','))
        if x<0.45: continue
        for n,part in enumerate(s.upper().split()):
            if re.fullmatch(r'\d+|AD',part): (top if y>0.5 else bot).append((x+n*1e-3,part))
    return [v for _,v in sorted(top)],[v for _,v in sorted(bot)]
obs=[(int(f[1:6]), toks(t[0] if t else '')) for f,*t in rows]
def subseq(a,b):
    it=iter(b); return all(x in it for x in a)
def fits(o,e):
    if o is None or e is None: return False
    ot,ob=o
    return bool(ot or ob) and subseq(ot,e['top']) and subseq(ob,e['bot'])
start={'top':['0','0'],'bot':['0','0']}
times=[None]*len(exp); k=0; j=0
while k < len(exp) and j < len(obs)-1:
    prev = exp[k-1] if k else start
    o=obs[j][1]; o2=obs[j+1][1]
    if not fits(o,prev):
        for d in range(3):
            if k+d < len(exp) and fits(o,exp[k+d]) and fits(o2,exp[k+d]) and not any(fits(o,exp[x]) for x in range(max(0,k-1), k+d)):
                times[k+d]=obs[j][0]; k=k+d+1; break
    j+=1
print(f"matched {sum(t is not None for t in times)} of {len(exp)}", file=sys.stderr)
print(json.dumps(times))
