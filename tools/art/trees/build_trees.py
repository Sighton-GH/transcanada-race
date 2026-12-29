"""Makes the game's trees: original models, built and drawn here, nothing downloaded.

For each species (first those of FOLIAGE_SPECIES in src/render/coastal-foliage.ts, in that order, then the larch and more kinds and ages) this script grows a tree from a few
numbers, with boughs of real needles and leaves (hundreds of thousands of them), and draws it with Blender's Cycles:

- far pictures: the whole tree from four sides (colour, cover, which way the surface faces, how shaded it is);
- bough pictures: one bough or leaf cluster, for the trees that stand near the road;
- near models: the same tree with each bough as a bent card, which carries its bough picture.

So the near tree and its far picture have the same boughs in the same places.

  pip install bpy pillow numpy ; python build_trees.py OUT [species,species] [--quick]
Then pack_trees.py packs OUT into public/art/trees.
"""
import bpy, sys, math, os, json
import numpy as np
OUT=sys.argv[1]; ONLY=next((a.split(',') for a in sys.argv[2:] if not a.startswith('--')),[]); QUICK='--quick' in sys.argv
os.makedirs(OUT,exist_ok=True)
H=20.3  # height of a tree at scale 1 (CARD_TREE_HEIGHT_M)
def rgb(r,g,b): return np.array([r,g,b],float)
# Leaf and needle colours are linear reflectance, measured order of magnitude for BC trees: green .05-.12, red and blue about half.
SPECIES=[
 dict(key='western-red-cedar',kind='conifer',R=4.25,base=2.2,n=150,shape=.62,pitch=(-2,-26),curl=.55,droop=.34,width=.56,bough='cedar',leaf=rgb(.052,.088,.024),tip=rgb(.085,.125,.036),bark=0,seed=11),
 dict(key='douglas-fir',kind='conifer',R=3.15,base=3.0,n=215,shape=.74,pitch=(32,-14),curl=.22,droop=.12,width=.62,bough='fir',leaf=rgb(.034,.066,.027),tip=rgb(.06,.10,.036),bark=0,seed=12),
 dict(key='veteran-red-cedar',kind='conifer',R=5.05,base=2.6,n=165,shape=.55,pitch=(-2,-24),curl=.5,droop=.32,width=.52,bough='cedar',leaf=rgb(.05,.082,.023),tip=rgb(.082,.118,.036),bark=0,seed=13,gaps=.2),
 dict(key='western-hemlock',kind='conifer',R=3.2,base=1.8,n=270,shape=.64,pitch=(12,-22),curl=-.1,droop=.3,width=.66,bough='hemlock',leaf=rgb(.04,.076,.03),tip=rgb(.075,.12,.045),bark=0,seed=14,nod=.8),
 dict(key='bigleaf-maple',kind='broad',R=6.4,cz=12.2,rz=7.6,n=330,size=1.7,leaf=rgb(.062,.105,.02),tip=rgb(.10,.15,.03),leafkind='maple',limbs=11,trunk=.62,bark=2,seed=15),
 dict(key='black-cottonwood',kind='broad',R=4.2,cz=12.0,rz=8.0,n=265,size=1.4,leaf=rgb(.055,.095,.026),tip=rgb(.09,.135,.04),leafkind='heart',limbs=10,trunk=.7,bark=2,seed=16),
 dict(key='red-alder',kind='broad',R=3.3,cz=11.8,rz=7.8,n=240,size=1.25,leaf=rgb(.048,.09,.024),tip=rgb(.08,.125,.034),leafkind='oval',limbs=9,trunk=.7,bark=3,seed=17),
 dict(key='lombardy-poplar',kind='broad',R=1.75,cz=11.3,rz=9.0,n=230,size=1.0,leaf=rgb(.05,.092,.024),tip=rgb(.08,.125,.034),leafkind='heart',limbs=16,trunk=.8,bark=2,seed=18,upright=.8),
 dict(key='ponderosa-pine',kind='pine',R=2.75,base=9.3,n=46,bough='longpine',leaf=rgb(.05,.08,.03),tip=rgb(.085,.115,.045),bark=1,seed=19,size=1.5),
 dict(key='big-sagebrush',kind='shrub',R=4.7,cz=2.4,rz=2.5,n=120,size=1.5,leaf=rgb(.15,.17,.125),tip=rgb(.22,.235,.165),leafkind='sage',limbs=12,trunk=.1,bark=2,seed=20),
 dict(key='engelmann-spruce',kind='conifer',R=2.95,base=1.0,n=330,shape=.7,pitch=(22,-20),curl=.3,droop=.14,width=.68,bough='spruce',leaf=rgb(.034,.06,.036),tip=rgb(.06,.092,.056),bark=0,seed=21),
 dict(key='subalpine-fir',kind='conifer',R=1.95,base=.5,n=350,shape=.74,pitch=(10,-22),curl=.15,droop=.12,width=.86,bough='spruce',leaf=rgb(.033,.062,.035),tip=rgb(.058,.092,.05),bark=2,seed=22),
 dict(key='lodgepole-pine',kind='pine',R=1.75,base=7.6,n=112,bough='shortpine',leaf=rgb(.044,.075,.03),tip=rgb(.075,.105,.042),bark=0,seed=23,size=.95),
 dict(key='trembling-aspen',kind='broad',R=2.25,cz=12.6,rz=7.3,n=205,size=1.1,leaf=rgb(.075,.125,.03),tip=rgb(.115,.17,.045),leafkind='round',limbs=9,trunk=.72,bark=4,seed=24),
 dict(key='western-larch',kind='conifer',R=2.6,base=4.6,n=150,shape=.72,pitch=(24,-12),curl=.25,droop=.13,width=.5,bough='larch',leaf=rgb(.075,.12,.035),tip=rgb(.105,.155,.05),bark=1,seed=26),
 dict(key='paper-birch',kind='broad',R=2.8,cz=12.4,rz=7.4,n=230,size=1.2,leaf=rgb(.066,.115,.027),tip=rgb(.105,.155,.04),leafkind='oval',limbs=9,trunk=.72,bark=4,seed=25),
]
# More kinds, ages and shapes. `tile` borrows the bough picture of another species; `views` pictures are drawn of the whole tree.
def like(of,**change): return dict(next(s for s in SPECIES if s['key']==of),tile=of,**{'views':2,**change})
EXTRAS=[
 dict(key='grand-fir',kind='conifer',R=3.0,base=1.0,n=300,shape=.68,pitch=(20,-16),curl=.2,droop=.14,width=.66,bough='hemlock',leaf=rgb(.036,.078,.026),tip=rgb(.066,.12,.036),bark=2,seed=31),
 like('engelmann-spruce',key='white-spruce',R=3.1,base=.7,shape=.68,n=310,pitch=(18,-12),seed=32),
 like('douglas-fir',key='young-douglas-fir',R=4.3,base=.4,shape=.98,n=185,pitch=(38,2),seed=33),
 like('douglas-fir',key='old-douglas-fir',R=3.3,base=8.6,shape=.46,n=125,gaps=.34,pitch=(24,-22),seed=34),
 like('western-red-cedar',key='young-red-cedar',R=3.7,base=.3,shape=.92,n=165,pitch=(16,-14),seed=35),
 like('western-hemlock',key='young-hemlock',R=3.6,base=.4,shape=.95,n=190,pitch=(18,-12),seed=36,nod=1.3),
 like('ponderosa-pine',key='young-ponderosa-pine',R=3.1,base=3.0,n=62,seed=37),
 like('ponderosa-pine',key='old-ponderosa-pine',R=3.5,base=10.8,n=44,seed=38),
 like('engelmann-spruce',key='old-engelmann-spruce',R=2.75,base=2.4,gaps=.16,n=290,shape=.56,pitch=(14,-28),seed=39),
 like('lodgepole-pine',key='young-lodgepole-pine',R=2.2,base=1.8,n=128,seed=40),
 like('lodgepole-pine',key='western-white-pine',R=2.8,base=5.2,n=104,size=1.35,seed=41),
 like('trembling-aspen',key='slim-aspen',R=1.7,cz=13.4,rz=6.2,n=150,seed=42),
 like('black-cottonwood',key='spreading-cottonwood',R=5.6,cz=12.0,rz=7.9,n=300,limbs=12,trunk=.5,seed=43),
 like('bigleaf-maple',key='tall-maple',R=4.9,cz=12.6,rz=7.2,n=260,seed=44),
 like('red-alder',key='slim-alder',R=2.5,cz=12.8,rz=6.9,n=180,seed=45),
 dict(key='vine-maple',kind='shrub',R=2.7,cz=2.9,rz=2.4,n=95,size=1.05,leaf=rgb(.075,.125,.025),tip=rgb(.115,.17,.035),leafkind='maple',limbs=12,trunk=.1,bark=2,seed=46,views=2),
 dict(key='willow',kind='shrub',R=2.5,cz=2.8,rz=2.5,n=120,size=1.0,leaf=rgb(.07,.105,.045),tip=rgb(.11,.15,.065),leafkind='willow',limbs=14,trunk=.1,bark=2,seed=47,views=2,upright=.7),
 like('western-red-cedar',key='rocky-mountain-juniper',R=4.6,base=.2,shape=.6,n=150,pitch=(48,20),droop=.05,curl=.1,seed=48),
 dict(key='snag',kind='conifer',R=2.5,base=4.5,n=84,shape=.5,pitch=(8,-24),curl=.1,droop=.2,width=.45,bough='larch',bare=True,gaps=.45,leaf=rgb(.1,.1,.1),tip=rgb(.1,.1,.1),bark=3,seed=49,views=2),
]
BARK=[rgb(.11,.078,.055),rgb(.26,.135,.07),rgb(.15,.13,.105),rgb(.2,.195,.175),rgb(.36,.35,.315)]
def norm(v): return v/np.maximum(1e-9,np.linalg.norm(v,axis=-1,keepdims=True))

class Mesh:
 """Collects triangles with a colour each."""
 def __init__(s): s.v=[];s.f=[];s.c=[];s.n=0
 def quads(s,p,c):  # p (k,4,3), c (k,3)
  k=len(p);s.v.append(p.reshape(-1,3));i=np.arange(k)[:,None]*4+s.n;s.f.append(np.concatenate([i+[0,1,2],i+[0,2,3]]));s.c.append(np.repeat(c,4,0));s.n+=k*4
 def tris(s,v,f,c): s.v.append(v);s.f.append(f+s.n);s.c.append(c);s.n+=len(v)
 def build(s,name):
  v=np.concatenate(s.v).astype(np.float32);f=np.concatenate(s.f).astype(np.int32);c=np.concatenate(s.c).astype(np.float32)
  m=bpy.data.meshes.new(name);m.vertices.add(len(v));m.vertices.foreach_set('co',v.ravel());m.loops.add(f.size);m.loops.foreach_set('vertex_index',f.ravel());m.polygons.add(len(f));m.polygons.foreach_set('loop_start',np.arange(0,f.size,3,dtype=np.int32));
  a=m.color_attributes.new('tone','FLOAT_COLOR','POINT');a.data.foreach_set('color',np.concatenate([c,np.ones((len(c),1),np.float32)],1).ravel());m.update();return m
def tube(mesh,path,radii,colour,sides=7):
 path=np.asarray(path,float);t=norm(np.gradient(path,axis=0));ref=np.array([0,0,1.]) if abs(t[0][2])<.9 else np.array([1.,0,0]);a=norm(np.cross(t,ref));b=np.cross(t,a)
 ang=np.linspace(0,2*np.pi,sides,endpoint=False);v=(path[:,None]+(a[:,None]*np.cos(ang)[None,:,None]+b[:,None]*np.sin(ang)[None,:,None])*np.asarray(radii)[:,None,None]).reshape(-1,3)
 f=[];n=len(path)
 for i in range(n-1):
  for j in range(sides):
   k=(j+1)%sides;f+=[[i*sides+j,i*sides+k,(i+1)*sides+j],[i*sides+k,(i+1)*sides+k,(i+1)*sides+j]]
 mesh.tris(v,np.array(f),np.tile(colour,(len(v),1)))
def needles(mesh,rng,base,axis,up,length,count,nlen,nwid,leaf,tip,spread=1.,flat=.0,fwd=.55,grow=0.):
 """Needles along many twigs at once: base (k,3), axis (k,3), up (k,3), length (k,)."""
 k=len(base);t=rng.random((k,count));side=np.cross(axis,up)
 at=base[:,None]+axis[:,None]*(t*length[:,None])[...,None]
 a=rng.random((k,count))*2*np.pi;radial=side[:,None]*np.cos(a)[...,None]+up[:,None]*(np.sin(a)*(1-flat))[...,None]
 d=norm(radial*spread+axis[:,None]*fwd+up[:,None]*grow);w=norm(np.cross(d,rng.normal(size=(k,count,3))))
 l=nlen*(.7+.5*rng.random((k,count)))[...,None];w=w*nwid*.5
 p=np.stack([at-w,at+w,at+d*l+w*.35,at+d*l-w*.35],2).reshape(-1,4,3)
 mix=np.clip(t*.75+rng.normal(0,.22,(k,count)),0,1).reshape(-1,1);mesh.quads(p,(leaf*(1-mix)+tip*mix)*(.8+.4*rng.random((k*count,1))))
def bough(kind,spec,rng):
 """One bough along +x, 1 long at its real size L, flat in x-y, up +z. Returns mesh and L."""
 m=Mesh();leaf,tip=spec['leaf'],spec['tip'];wood=BARK[spec['bark']]*.7
 if kind in('fir','spruce','hemlock','cedar','larch'):
  L=3.0;w=spec['width'];hang={'larch':.12,'fir':.05,'spruce':.08,'hemlock':.16,'cedar':.38}[kind];n={'larch':17,'fir':13,'spruce':14,'hemlock':15,'cedar':12}[kind];open_=kind!='larch'
  tube(m,[[0,0,0],[L*.5,0,.0],[L,0,0]],[.024,.013,.003],wood*(.5 if open_ else 1),5)
  s=(np.arange(n*2)//2+.5+rng.random(n*2)*.6)/n;sd=np.where(np.arange(n*2)%2,1.,-1.)
  # Outline of the bough: widest a third of the way out, pointed at the end, ragged.
  half=L*w*.5*np.minimum(1,s/.22+.25)*np.clip(1.12*(1-s),0,1)**.62*(.7+.45*rng.random(n*2))+.05
  ang=np.radians({'larch':55,'fir':58,'spruce':55,'hemlock':62,'cedar':52}[kind]+rng.normal(0,6,n*2));lat=half/np.sin(ang)
  ax=np.stack([np.cos(ang),sd*np.sin(ang),-hang*(.5+rng.random(n*2))],1);ax=norm(ax);bs=np.stack([s*L*.97,0*s,0*s],1)
  B=[];A=[];Ln=[]
  for i in range(n*2):
   q=max(2,int(lat[i]/(.034 if kind!='cedar' else .036)));u=(np.arange(q)+rng.random(q)*.5)/q;sg=np.where(np.arange(q)%2,1.,-1.)
   # Each branchlet is a finger of its own, with air between it and the next.
   sub=({'larch':.31,'cedar':.21}.get(kind,.16))*(1-u*(.72 if not open_ else .6))*(.6+.55*rng.random(q))*min(1,.35+lat[i]/.6);z=np.array([0,0,1.]);side=norm(np.cross(z,ax[i]))
   sag=-hang*lat[i]*(u**1.6)*.6
   B.append(bs[i]+ax[i]*(u*lat[i])[:,None]+z*sag[:,None]);A.append(norm(ax[i]*.78+side*sg[:,None]*.72+z*(-hang*1.2+rng.normal(0,.13,q))[:,None]));Ln.append(sub)
   B.append(bs[i][None]);A.append(ax[i][None]);Ln.append(np.array([lat[i]]))
  if open_: # The stem is dressed too, and ends in a leader with short shoots.
   q=26;u=np.arange(q)/q;B.append(np.stack([u*L*.97,0*u,0*u+.01],1));A.append(np.tile([1.,0,.04],(q,1)));Ln.append(np.full(q,L/q*1.6))
  B=np.concatenate(B);A=np.concatenate(A);Ln=np.concatenate(Ln);U=norm(np.cross(A,np.cross(np.array([0,0,1.]),A)));U=U*np.sign(U[:,2:3]+1e-9)
  if kind=='cedar': # Flat sprays of scale leaves: narrow ribbons that fork.
   needles(m,rng,B,A,U,Ln,46,.05,.012,leaf,tip,spread=1.,flat=.9,fwd=1.1,grow=-.2)
  elif kind=='larch':
   for k in np.flatnonzero(Ln>.12)[::2]: tube(m,[B[k],B[k]+A[k]*Ln[k]],[.006,.003],wood,3)
   if not spec.get('bare'): needles(m,rng,B,A,U,Ln,46,.04,.0062,leaf,tip,spread=1.,flat=.1,fwd=.35,grow=.2)
  else:
   nl={'fir':.032,'spruce':.026,'hemlock':.024}[kind];needles(m,rng,B,A,U,Ln,112,nl*1.3,.0058,leaf,tip,spread=1.,flat={'fir':.45,'spruce':.0,'hemlock':.75}[kind],fwd=.5,grow=.18)
  return m,L
 if kind in('longpine','shortpine'):
  long=kind=='longpine';L=1.5;nl=.20 if long else .075;tube(m,[[0,0,0],[L*.6,0,.04],[L,0,.16]],[.028,.018,.007],wood,5);B=[];A=[];Ln=[]
  for i in range(17 if long else 34):
   s=.3+.7*rng.random();sd=1 if i%2 else -1;l=(.55 if long else .5)*(1.15-s*.7)*(.7+.5*rng.random());a=norm(np.array([.75,sd*(.55+.4*rng.random()),.25+.35*rng.random()]));b=np.array([s*L,0,.12*s]);tube(m,[b,b+a*l*.6,b+a*l],[.011,.008,.005],wood,4);k=.42 if long else .75;B.append(b+a*l*(1-k));A.append(a);Ln.append(l*k)
  B.append(np.array([L*.75,0,.1]));A.append(norm(np.array([1.,0,.3])));Ln.append(.4);B,A,Ln=np.array(B),np.array(A),np.array(Ln);U=norm(np.cross(A,np.cross(np.array([0,0,1.]),A)))
  needles(m,rng,B,A,U,Ln,520 if long else 420,nl,.0065 if long else .006,leaf,tip,spread=1.,fwd=.75 if long else .8,grow=.12);return m,L
def leafshape(kind):
 if kind=='maple':
  a=np.radians([-90,-60,-35,-5,12,34,52,70,90,110,128,146,168,185,215,240]);r=np.array([.12,.42,.45,.95,.42,.98,.5,.8,1.05,.8,.5,.98,.42,.95,.45,.42]);return np.stack([np.cos(a)*r*.55,np.sin(a)*r*.55+.1],1),.24
 if kind=='heart': return np.array([[0,-.35],[.32,-.42],[.45,-.1],[.25,.25],[0,.6],[-.25,.25],[-.45,-.1],[-.32,-.42]]),.105
 if kind=='round': return np.array([[0,-.42],[.32,-.32],[.46,0],[.3,.32],[0,.5],[-.3,.32],[-.46,0],[-.32,-.32]]),.062
 if kind=='willow': return np.array([[0,-.5],[.09,-.2],[.11,.1],[0,.62],[-.11,.1],[-.09,-.2]]),.115
 if kind=='sage': return np.array([[0,-.5],[.13,0],[.16,.5],[-.16,.5],[-.13,0]]),.11
 return np.array([[0,-.5],[.27,-.25],[.33,.05],[.18,.38],[0,.58],[-.18,.38],[-.33,.05],[-.27,-.25]]),.095
def twigs(spec,rng):
 """The same branch end in winter: a few forked limbs with fine twigs, open enough for the sky to show through the crown."""
 m=Mesh();S=spec['size'];wood=BARK[spec['bark']]*.55
 for i in range(8):
  a=rng.random()*2*np.pi;r=.56*S*math.sqrt(rng.random()*.9+.1);end=np.array([math.cos(a)*r,math.sin(a)*r,S*(.12+.34*rng.random())-r*r*.2/S]);st=np.array([0,0,-S*.3]);mid=(st+end)/2+np.array([0,0,S*.05])+rng.normal(0,.04,3);tube(m,[st,mid,end],[.026,.015,.005],wood,4)
  for j in range(4):
   t=.3+.65*rng.random();b=(st*(1-t)+mid*t if t<.5 else mid*(2-2*t)+end*(2*t-1));d=norm(end-st+rng.normal(0,.4,3)*S);l=S*(.14+.22*rng.random());e=b+d*l;tube(m,[b,e],[.0075,.003],wood*1.1,3)
   for k in range(2): u=.35+.6*rng.random();c=b+(e-b)*u;tube(m,[c,c+norm(d+rng.normal(0,.55,3))*l*.5],[.0038,.002],wood*1.15,3)
 return m,S
def cluster(spec,rng):
 if spec.get('bare'): return twigs(spec,rng)
 m=Mesh();wood=BARK[spec['bark']]*.6;S=spec['size'];shape,size=leafshape(spec['leafkind']);k=len(shape);n={'maple':460,'heart':1200,'round':2300,'oval':1450,'sage':1500,'willow':1500}[spec['leafkind']];tw=[]
 for i in range(16):
  a=rng.random()*2*np.pi;r=.5*S*math.sqrt(rng.random()*.95+.05);end=np.array([math.cos(a)*r,math.sin(a)*r,S*(.12+.2*rng.random())-r*r*.35/S]);start=np.array([0,0,-S*.3]);mid=(start+end)/2+np.array([0,0,S*.05]);tube(m,[start,mid,end],[.022,.012,.004],wood,4);tw.append((start,mid,end))
 pick=rng.integers(0,16,n);u=.3+.7*rng.random(n);P=np.array([tw[i][1]*(1-(x-.3)/.7)+tw[i][2]*((x-.3)/.7) for i,x in zip(pick,u)])+rng.normal(0,.105*S,(n,3))*[1,1,.6]
 nrm=norm(rng.normal(0,.42,(n,3))+[0,0,.75]+norm(P)*.5);yax=norm(np.cross(nrm,rng.normal(size=(n,3))));yax=norm(yax+np.array([0,0,-.35]));xax=norm(np.cross(yax,nrm));sc=size*(.7+.55*rng.random(n))
 v=P[:,None]+(xax[:,None]*shape[None,:,:1]+yax[:,None]*shape[None,:,1:2])*sc[:,None,None]+nrm[:,None]*(-np.abs(shape[None,:,:1])*.28*sc[:,None,None]);c0=P
 allv=np.concatenate([c0[:,None],v],1).reshape(-1,3);f=np.concatenate([np.stack([np.arange(n)*(k+1),np.arange(n)*(k+1)+1+j,np.arange(n)*(k+1)+1+(j+1)%k],1) for j in range(k)])
 h=np.clip((P[:,2]/S+.15)*1.4,0,1)[:,None];col=(spec['leaf']*(1-h)+spec['tip']*h)*(.75+.5*rng.random((n,1)));m.tris(allv,f,np.repeat(col,k+1,0));return m,S

def grow(spec):
 """Where every bough of a tree is: base, outward direction, length, droop, roll."""
 rng=np.random.default_rng(spec['seed']);out=[];trunk=[]
 if spec['kind']=='conifer':
  lean=rng.normal(0,.12,2);top=H-.15
  def axis(z): t=z/H;return np.array([lean[0]*math.sin(t*3)+(spec.get('nod',0)*max(0,t-.93)**1.5*18),lean[1]*math.sin(t*2.2+1),0])
  n=spec['n'];az=rng.random()*6.28
  for i in range(n):
   q=((i+.5)/n)**.86;z=top-(top-spec['base'])*q  # q 0 at the top
   r=spec['R']*(.05+.95*q**spec['shape'])*(1-max(0,q-.88)*1.6)*(.82+.32*rng.random())
   if rng.random()<spec.get('gaps',.06) and q>.15: r*=.5
   az+=2.39996+rng.normal(0,.25);p0,p1=spec['pitch'];pitch=math.radians(p0+(p1-p0)*min(1,q*1.15)+rng.normal(0,5))
   if q<.045: pitch=math.radians(80-q*700);r=.28+.12*rng.random();r*=math.cos(pitch)
   out.append(dict(at=axis(z)+[0,0,z],az=az,pitch=pitch,L=max(.3,r/math.cos(min(pitch,1.45))),droop=spec['droop']*(.5+q*.8),curl=spec['curl']*(.4+.6*q),roll=rng.normal(0,.22),flip=bool(rng.random()<.5)))
  zs=np.linspace(-1.5,H-.1,12);r=np.array([.40*(1-max(0,z)/H)**.85+.012 for z in zs]);r[1 if zs[1]<1 else 0]*=1.12;r[0]*=1.45;trunk.append((np.array([axis(max(0,z))+[0,0,z] for z in zs]),r*(1.15 if 'veteran' in spec['key'] else 1)*(.72 if spec['R']<1.5 else 1)))
 elif spec['kind']=='pine':
  n=spec['n'];az=0;zs=np.linspace(-1.5,H-.7,12);r=np.array([.34*(1-max(0,z)/H*.86) for z in zs]);r[0]*=1.4;r[1]*=1.1;s=.72 if spec['R']<1.5 else 1.;trunk.append((np.array([[.1*math.sin(z*.4),.08*math.sin(z*.3+1),z] for z in zs]),r*s))
  for i in range(n):
   q=(i+.5)/n;z=H-1.7-(H-1.7-spec['base'])*q;az+=2.39996+rng.normal(0,.4);r=spec['R']*max(.12,math.sin(math.pi*min(1,.1+q*.88))**.7)*(.6+.5*rng.random());p=math.radians(48-62*q+rng.normal(0,9));p0=np.array([.1*math.sin(z*.4),.08*math.sin(z*.3+1),z]);d=np.array([math.cos(az)*math.cos(p),math.sin(az)*math.cos(p),math.sin(p)])
   end=p0+d*max(0,r-spec['size']*.75);trunk.append((np.array([p0,(p0+end)/2+[0,0,.08],end]),np.array([.055,.04,.028])*(.5+q*.7)*s))
   for k in range(3 if r>1.4 else 2 if r>.7 else 1): 
    a2=az+(k-(1 if r>1.4 else .5 if r>.7 else 0))*.75+rng.normal(0,.15);st=p0+(end-p0)*(1-.32*k*(r>.7));out.append(dict(at=st,az=a2,pitch=p+.18+rng.normal(0,.15),L=spec['size']*(.75+.5*rng.random()),droop=-.12,curl=0,roll=rng.random()*6.28,flip=bool(rng.random()<.5)))
 else:
  n=spec['n'];C=np.array([0,0,spec['cz']]);R=np.array([spec['R'],spec['R'],spec['rz']]);ph=rng.random(4)*6.28;pts=[]
  low=spec['trunk']*H if spec['kind']=='broad' else .3
  while len(pts)<n:
   d=norm(rng.normal(size=3));a=math.atan2(d[1],d[0]);lump=1+.13*math.sin(3*a+ph[0]+d[2]*3)+.10*math.sin(5*a+ph[1]-d[2]*5)+.07*math.sin(d[2]*9+ph[2]);rad=(.52+.48*rng.random()**.55)*lump;p=C+d*R*rad*.9
   taper=1-max(0,(p[2]-C[2])/spec['rz'])*.18
   p[:2]*=taper
   if spec['kind']=='shrub' and p[2]<.3: continue
   pts.append((p,d))
  limbs=[]
  for i in range(spec['limbs']):
   a=i*2.39996+rng.normal(0,.3);h=(.32+.5*(i/spec['limbs']))*(C[2]) if spec['kind']=='broad' else .2;u=spec.get('upright',.45);reach=spec['R']*(.6+.25*rng.random());end=np.array([math.cos(a)*reach,math.sin(a)*reach,min(H-1.5 if spec['kind']=='broad' else 2.4,h+reach*(1.0+u*1.8))]);st=np.array([0,0,h]);mid=(st+end)/2+np.array([math.cos(a),math.sin(a),0])*reach*.12
   path=np.array([st,st*.45+mid*.55,mid,(mid+end)/2,end]);limbs.append(path);trunk.append((path,np.array([.13,.10,.08,.055,.03])*(.6+.4*spec['R']/5)))
  if spec['kind']=='broad':
   zs=np.linspace(-1.5,low+2,9);r=.34*(1-np.maximum(0,zs)/(low+3.5));r[0]*=1.5;r[1]*=1.12;trunk.insert(0,(np.array([[.16*math.sin(z*.35+ph[3]),.12*math.sin(z*.27),z] for z in zs]),r*(.75 if spec['R']<2.6 else 1)))
  allp=np.concatenate([l[1:] for l in limbs]+([trunk[0][0][5:]] if spec['kind']=='broad' else []))
  for p,d in pts:
   j=np.argmin(np.linalg.norm(allp-p,axis=1)+np.maximum(0,allp[:,2]-p[2])*.6);s=allp[j];trunk.append((np.array([s,(s+p)/2+[0,0,.12],p-d*.2]),np.array([.035,.022,.012])))
   up=norm(d*np.array([1,1,.8])+[0,0,.75]);out.append(dict(at=p,up=up,L=spec['size']*(.8+.45*rng.random()),yaw=rng.random()*6.28))
 if spec['key'].startswith('canopy-'):
  # Pendant vines from the outer limbs. Keep their attachment on an actual branch.
  for limb in limbs[::3]:
   tip=limb[-1]
   length=min(tip[2]-.5,spec['rz']*1.5)
   if length<1: continue
   strand=np.array([tip+[.17*math.sin(t*7),.22*math.sin(t*5),-length*t] for t in np.linspace(0,1,9)])
   trunk.append((strand,np.linspace(.037,.012,len(strand))))
   for i,p in enumerate(strand[1::2]):
    out.append(dict(at=p,up=norm(np.array([(-1)**i,.3,-.1])),L=.6,yaw=i*2.4))
 if spec['key']=='palm' or spec['key']=='banana':
  # Drooping whorls. Each leaf follows a curved midrib.
  for i in range(10):
   a=i*2.39996
   blade=np.array([[math.cos(a)*spec['R']*t,math.sin(a)*spec['R']*t,spec['cz']+spec['rz']*(2*t-3*t*t)] for t in np.linspace(0,1,7)])
   trunk.append((blade,np.linspace(.1,.012,7)))
   for p in blade[1::2]:
    out.append(dict(at=p,up=norm(np.array([math.cos(a),math.sin(a),.2])),L=1.5,yaw=a))
 if spec['key']=='mangrove':
  for angle in np.linspace(0,2*math.pi,9,endpoint=False):
   x,y=math.cos(angle),math.sin(angle)
   trunk.append((np.array([[0,0,3],[1.4*x,1.4*y,2],[2*x,2*y,-.5]]),np.array([.18,.11,.05])))
 if spec['key']=='bamboo':
  for x in [-.65,.7]:
   trunk.append((np.array([[x,0,-.4],[x,0,6],[x*1.4,0,14]]),np.array([.12,.1,.07])))
 return out,trunk

def bend(v,b,L):
 """Bends points of a flat bough (x along it, unit length 1..) by its droop and curl: down in the middle, tip up."""
 x=np.clip(v[:,0],0,1.2);z=-b['droop']*x*x*1.6+b['curl']*.55*np.maximum(0,x-.35)**2*1.6;w=v.copy();w[:,2]+=z;w[:,0]=x*(1-abs(b['droop'])*.12*x);return w
def bough_matrix(b,L0):
 ca,sa,cp,sp=math.cos(b['az']),math.sin(b['az']),math.cos(b['pitch']),math.sin(b['pitch']);x=np.array([ca*cp,sa*cp,sp]);y=np.array([-sa,ca,0.]);z=np.cross(x,y);cr,sr=math.cos(b['roll']),math.sin(b['roll']);y,z=y*cr+z*sr,z*cr-y*sr
 if b['flip']: y=-y
 return np.stack([x,y,z],1)*b['L']
def up_matrix(b):
 z=b['up'];x=norm(np.cross(z,[math.cos(b['yaw']),math.sin(b['yaw']),.01]));return np.stack([x,np.cross(z,x),z],1)*b['L']

def material():
 m=bpy.data.materials.new('leafy');m.use_nodes=True;nt=m.node_tree;nt.nodes.clear();a=nt.nodes.new('ShaderNodeAttribute');a.attribute_name='tone';d=nt.nodes.new('ShaderNodeBsdfDiffuse');o=nt.nodes.new('ShaderNodeOutputMaterial');i=nt.nodes.new('ShaderNodeObjectInfo');mx=nt.nodes.new('ShaderNodeVectorMath');mx.operation='SCALE';r=nt.nodes.new('ShaderNodeMapRange');r.inputs['To Min'].default_value=.78;r.inputs['To Max'].default_value=1.24
 nt.links.new(i.outputs['Random'],r.inputs['Value']);nt.links.new(a.outputs['Color'],mx.inputs[0]);nt.links.new(r.outputs['Result'],mx.inputs['Scale']);nt.links.new(mx.outputs[0],d.inputs['Color']);nt.links.new(d.outputs[0],o.inputs['Surface']);return m
def scene(w,h,ortho,samples,ao):
 s=bpy.context.scene;s.render.engine='CYCLES';s.cycles.device='CPU';s.cycles.samples=samples;s.cycles.use_denoising=False;s.cycles.max_bounces=0;s.render.film_transparent=True;s.render.resolution_x=w;s.render.resolution_y=h;s.render.resolution_percentage=100;s.render.threads_mode='FIXED';s.render.threads=int(os.environ.get('THREADS','2'));s.cycles.filter_width=1.0
 if not s.world: s.world=bpy.data.worlds.new('w')
 s.world.light_settings.distance=ao;v=s.view_layers[0];v.use_pass_diffuse_color=True;v.use_pass_normal=True;v.use_pass_ambient_occlusion=True;v.use_pass_position=True
 c=bpy.data.cameras.new('c');c.type='ORTHO';c.ortho_scale=ortho;c.clip_end=200;o=bpy.data.objects.new('c',c);s.collection.objects.link(o);s.camera=o;return s,o
def render(s,name):
 s.render.image_settings.media_type='MULTI_LAYER_IMAGE' if hasattr(s.render.image_settings,'media_type') else s.render.image_settings.media_type
 s.render.image_settings.file_format='OPEN_EXR_MULTILAYER';s.render.image_settings.color_depth='32';p=os.path.join(OUT,name+'.exr');s.render.filepath=p;bpy.ops.render.render(write_still=True);return p
def clear():
 bpy.ops.wm.read_factory_settings(use_empty=True)

ORDER=[s for s in SPECIES if s['key']!='western-larch']+[s for s in SPECIES if s['key']=='western-larch']+EXTRAS
# Separate opt-in atlas. Preserve every existing species index and default render.
if '--warm' in sys.argv:
 ORDER=[
  like('bigleaf-maple',key='canopy-high',R=6.9,cz=14,rz=5,n=370,seed=801),
  like('red-alder',key='canopy-middle',R=5,cz=10,rz=5,n=260,seed=802),
  like('red-alder',key='canopy-low',R=3,cz=6,rz=3,n=145,seed=803),
  like('bigleaf-maple',key='palm',R=4.5,cz=17,rz=1.7,n=58,limbs=12,trunk=.84,seed=804),
  like('bigleaf-maple',key='acacia',R=7.5,cz=10,rz=1.7,n=225,limbs=16,trunk=.36,seed=805),
  like('lombardy-poplar',key='bamboo',R=.95,cz=9,rz=8,n=90,limbs=6,seed=806),
  like('red-alder',key='rubber',R=3.8,cz=11,rz=4.6,n=175,seed=807),
  like('bigleaf-maple',key='banana',R=3.1,cz=6,rz=2,n=40,limbs=6,size=2.6,seed=808),
  like('red-alder',key='fruit',R=4.2,cz=6,rz=4,n=126,trunk=.2,seed=809),
  like('red-alder',key='mangrove',R=3.9,cz=5,rz=3,n=150,trunk=.21,seed=810)]
PARTS=next((a.split('=')[1].split(',') for a in sys.argv if a.startswith('--parts=')),['bough','tree'])
WINTER='--bare' in sys.argv
for index,spec in enumerate(ORDER):
 if ONLY and spec['key'] not in ONLY: continue
 if WINTER:
  if spec['key'] in('big-sagebrush','snag') or spec['kind'] not in('broad','shrub') and spec['key']!='western-larch': continue
  spec=dict(spec,bare=True)
 TAG='bare-' if WINTER else ''
 clear();rng=np.random.default_rng(spec['seed']+100);mat=material();boughs,trunk=grow(spec);kinds=[]
 for variant in range(1 if QUICK else 2):
  data,L0=(bough(spec['bough'],spec,rng) if 'bough' in spec else cluster(spec,rng));kinds.append((data,L0))
 # 1. The bough picture, from above.
 s,cam=scene(256 if QUICK else 1024,256 if QUICK else 1024,1.,16 if QUICK else 64,.12)
 me=kinds[0][0].build('bough');me.materials.append(mat);o=bpy.data.objects.new('b',me);s.collection.objects.link(o);L0=kinds[0][1]
 if 'bough' in spec: o.scale=(1/L0,)*3;pine=spec['kind']=='pine';half={'longpine':.5,'shortpine':.42}.get(spec['bough'],spec.get('width',.6)*.5+.12);span=1.36 if pine else 1.06;cam.location=(span/2-.01,0,5);cam.data.ortho_scale=span;o.scale=(1/L0,span/2/half/L0,1/L0)
 else: half=.5;o.scale=(1/(L0*1.36),)*3;cam.location=(0,0,5);cam.data.ortho_scale=1.
 cam.rotation_euler=(0,0,0)
 if 'bough' in PARTS and 'tile' not in spec: render(s,f'{TAG}bough-{index:02d}')
 bpy.data.objects.remove(o)
 if 'tree' not in PARTS: print('DONE',spec['key'],flush=True);continue
 # 2. The whole tree: each bough bent as its card is.
 tr=Mesh();bark=BARK[spec['bark']]
 for path,r in trunk: tube(tr,path,r,bark if len(path)>8 else bark*.6,12 if len(path)>8 else 5)
 tm=tr.build('trunk');tm.materials.append(mat);s.collection.objects.link(bpy.data.objects.new('trunk',tm));raw=[]
 for d,l in kinds: raw.append((np.concatenate(d.v)/l,np.concatenate(d.f),np.concatenate(d.c)))
 from mathutils import Matrix
 if 'bough' in spec:
  # Bent boughs come in a few degrees of droop, shared by the boughs nearest to each.
  dr=np.array([[b['droop'],b['curl']] for b in boughs]);levels=np.linspace(0,1,3 if QUICK else 5);lib={}
  for i,b in enumerate(boughs):
   v=i%len(raw);t=0 if np.ptp(dr[:,0])<1e-6 else (b['droop']-dr[:,0].min())/np.ptp(dr[:,0]);j=int(np.argmin(abs(levels-t)));key=(v,j)
   if key not in lib:
    q=dict(droop=dr[:,0].min()+levels[j]*np.ptp(dr[:,0]),curl=dr[:,1].min()+levels[j]*np.ptp(dr[:,1]));mm=Mesh();mm.tris(bend(raw[v][0],q,1),raw[v][1],raw[v][2]);x=mm.build(f'b{key}');x.materials.append(mat);lib[key]=x
   M=np.eye(4);M[:3,:3]=bough_matrix(b,1);M[:3,3]=b['at'];o=bpy.data.objects.new('b',lib[key]);o.matrix_world=Matrix(M.tolist());s.collection.objects.link(o)
 else:
  lib=[]
  for v,f,c in raw: mm=Mesh();mm.tris(v,f,c);x=mm.build('cl');x.materials.append(mat);lib.append(x)
  for i,b in enumerate(boughs): M=np.eye(4);M[:3,:3]=up_matrix(b);M[:3,3]=b['at'];o=bpy.data.objects.new('b',lib[i%len(lib)]);o.matrix_world=Matrix(M.tolist());s.collection.objects.link(o)
 # Frame: the card is 21 m tall, its foot .1 m under the ground line, and as wide as the crown needs.
 pts=np.concatenate([b['at'][None]+(bough_matrix(b,1) if 'bough' in spec else up_matrix(b)*.6)[:,0][None]*1.05 for b in boughs]);W=2*float(np.max(np.hypot(pts[:,0],pts[:,1])))+.6;tall=21. if spec['kind']!='shrub' else 5.6
 frame=max(W,tall/2) if spec['kind']!='shrub' else max(W,tall)
 s.render.resolution_x=(128 if QUICK else 512);s.render.resolution_y=int(round(s.render.resolution_x*tall/frame));s.cycles.samples=12 if QUICK else 48;s.world.light_settings.distance=1.6;cam.data.ortho_scale=max(frame,tall)
 for view in range(1 if QUICK else 2 if WINTER else spec.get('views',4)):
  a=view*math.pi/2+.4;cam.location=(math.sin(a)*60,-math.cos(a)*60,tall/2-.1);cam.rotation_euler=(math.pi/2,0,a);render(s,f'{TAG}tree-{index:02d}-{view}')
 # 3. The near model's numbers, for pack_trees.py.
 json.dump(dict(index=index,tile=next(i for i,o in enumerate(ORDER) if o['key']==spec.get('tile',spec['key'])),key=spec['key'],kind=spec['kind'],bark=spec['bark'],barkColour=bark.tolist(),frame=frame,tall=tall,half=half,span=1.36 if spec['kind']=='pine' else 1.06,
  boughs=[{k:(v.tolist() if isinstance(v,np.ndarray) else v) for k,v in b.items()} for b in boughs],
  trunk=[dict(path=p.tolist(),r=np.asarray(r).tolist()) for p,r in trunk]),open(os.path.join(OUT,f'{TAG}tree-{index:02d}.json'),'w'))
 print('DONE',spec['key'],len(boughs),frame,flush=True)
