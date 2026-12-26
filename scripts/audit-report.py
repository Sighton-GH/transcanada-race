import json
R=json.load(open('rows.json'));print(len(R),R[-1]['km'])
def runs(f,minkm,gap=.3):
  o=[];c=None
  for r in R:
    if f(r):
      if c and r['km']-c[1]<=gap:c[1]=r['km'];c[2].append(r)
      else:
        if c:o.append(c)
        c=[r['km'],r['km'],[r]]
  if c:o.append(c)
  return [c for c in o if c[1]-c[0]>=minkm]
def show(t,f,m,x):
  L=runs(f,m);print(f'\n## {t}: {sum(c[1]-c[0] for c in L):.1f} km in {len(L)}');
  for c in L:print(f'{c[0]:.1f}-{c[1]:.1f}',x(c[2]))
mx=lambda k:(lambda q:f'max {max(abs(r[k]) for r in q if r[k] is not None):.0f} m')
show('off line >12 m',lambda r:r['d']>12,.2,mx('d'))
show('game two-way, map one-way (divided)',lambda r:r['und'] and r.get('one'),.4,lambda q:'')
show('game divided, map two-way',lambda r:not r['und'] and r.get('one') is False,.4,lambda q:'')
show('carriageways >20 m apart',lambda r:r['gap'] is not None and 20<abs(r['gap'])<200,.4,mx('gap'))
show('map bridge, game road',lambda r:r.get('br') not in (None,'no') and r['st']!='bridge',.05,lambda q:q[0]['g'] and f"{q[0]['g']['lat']:.4f},{q[0]['g']['lon']:.4f}")
show('game bridge, map plain road',lambda r:r['st']=='bridge' and r.get('br') in (None,'no') ,.1,lambda q:'')
show('map tunnel/shed/cover',lambda r:r.get('tun') not in (None,'no'),.05,lambda q:q[0]['tun']+' game='+q[len(q)//2]['st'])
show('game tunnel',lambda r:r['st']=='tunnel',0,lambda q:str(q[len(q)//2].get('tun')))
import collections
