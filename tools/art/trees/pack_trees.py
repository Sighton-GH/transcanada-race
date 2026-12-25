"""Packs what build_trees.py drew into the files the game loads: public/art/trees/*.

- far-colour.webp, far-shape.webp: whole trees, 16 across: colour; and facing (red, green), cover (blue).
- near-colour.webp, near-shape.webp: boughs and leaf clusters, 8 across, laid out the same way.
- shadow.webp: small silhouettes with real transparency, for the sun's shadow maps.
- near.bin: the near models (layout in src/render/look/tree-models.ts).
- half-*.webp: the same pictures at half size, for the lighter graphics levels and phones.
Prints the generated module's contents (sizes, hashes, tile table).

  python pack_trees.py IN public/art/trees src/render/generated/trees.ts
"""
import sys, os, json, glob, math, hashlib, struct
import numpy as np, OpenEXR
from PIL import Image
IN,OUT,MODULE=sys.argv[1:4];os.makedirs(OUT,exist_ok=True)
# Tree colours are dark: kept brighter in the files, so the compression keeps their detail (TREE_SHEET.gain takes it back).
GAIN=2.6
FAR=(256,512);NEAR=512;FAR_COLUMNS=16;NEAR_COLUMNS=8
def load(p):
 with OpenEXR.File(p,separate_channels=True) as f: c={k:np.array(v.pixels) for q in f.parts for k,v in q.channels.items()}
 g=lambda n:next(v for k,v in c.items() if k.endswith(n));v=lambda n:np.stack([g(n+'.'+x) for x in 'XYZ'],-1)
 return g('Combined.A'),np.stack([g('Diffuse Color.'+x) for x in 'RGB'],-1),np.clip(g('Ambient Occlusion.R'),0,1),v('Normal'),v('Position')
def blurred(a,n):
 for _ in range(n):
  p=np.pad(a,((1,1),(1,1))+((0,0),)*(a.ndim-2),'edge');a=(p[:-2,1:-1]+p[2:,1:-1]+p[1:-1,:-2]+p[1:-1,2:]+p[1:-1,1:-1]*2)/6
 return a
def spread(rgb,a):
 """Leaf colour carried out over the empty pixels, so edges never fade to black."""
 h,w=a.shape;levels=[(rgb*a[...,None],a)]
 while min(levels[-1][1].shape)>2:
  c,m=levels[-1];H,W=m.shape[0]//2*2,m.shape[1]//2*2;levels.append((sum(c[i:H:2,j:W:2] for i in(0,1) for j in(0,1))/4,sum(m[i:H:2,j:W:2] for i in(0,1) for j in(0,1))/4))
 out=levels[-1][0]/np.maximum(levels[-1][1],1e-6)[...,None]
 for c,m in reversed(levels[:-1]):
  up=out.repeat(2,0).repeat(2,1);up=np.pad(up,((0,max(0,m.shape[0]-up.shape[0])),(0,max(0,m.shape[1]-up.shape[1])),(0,0)),'edge')[:m.shape[0],:m.shape[1]];k=np.clip(m*3,0,1)[...,None];out=np.where(m[...,None]>1e-4,c/np.maximum(m,1e-4)[...,None],up)*k+up*(1-k)
 return out
def fit(img,w,h): return np.stack([np.asarray(Image.fromarray(img[...,i].astype(np.float32)).resize((w,h),Image.BOX if img.shape[1]>=w*1.9 else Image.LANCZOS)) for i in range(img.shape[-1])],-1)
def tile(path,w,h,normal):
 a,dc,ao,n,p=load(path);nn=normal(n,p);k=np.maximum(a,1e-3);open_=np.clip(ao/k,0,1);side=n/np.maximum(1e-6,np.linalg.norm(n,axis=-1,keepdims=True))
 # Shade inside the crown and light on what faces up, so needles and leaves stay apart in the picture; the mean stays at .8.
 shade=(.10+1.0*open_**1.7)*(.74+.42*np.where(side[...,2]>0,side[...,2],side[...,2]*.6));shade=np.clip(shade,.05,2);shade=shade*.8/np.maximum(.05,(shade*a).sum()/max(1e-6,a.sum()));col=dc/k[...,None]*shade[...,None]*GAIN;m=np.concatenate([col*a[...,None],nn*a[...,None],a[...,None]],-1);m=fit(m,w,h);A=np.clip(m[...,6],0,1);c=spread(m[...,:3]/np.maximum(A,1e-4)[...,None],A);q=spread(m[...,3:6]/np.maximum(A,1e-4)[...,None],A);q/=np.maximum(1e-6,np.linalg.norm(q,axis=-1,keepdims=True))
 return np.clip(c,0,1),q,A
meta=[json.load(open(p)) for p in sorted(glob.glob(IN+'/tree-??.json'))]
bare=[m['index'] for m in meta if os.path.exists(f"{IN}/bare-tree-{m['index']:02d}-0.exr")]
for m in meta: m.setdefault('tile',m['index'])
assert [m['index'] for m in meta]==list(range(len(meta))),'a tree is missing'
far=[(f"tree-{m['index']:02d}-{v}",m,v) for m in meta for v in range(2)]+[(f'bare-tree-{i:02d}-{v}',meta[i],v) for i in bare for v in range(2)]
# Ages of one species share its bough picture.
near=[(f"bough-{m['index']:02d}",m) for m in meta if m['tile']==m['index']]+[(f'bare-bough-{i:02d}',meta[i]) for i in bare if meta[i]['tile']==i];place={n:i for i,(n,m) in enumerate(near)}
def crown(m,view):
 a=view*math.pi/2+.4;right=np.array([math.cos(a),math.sin(a),0]);to=np.array([math.sin(a),-math.cos(a),0]);P=np.array([b['at'] for b in m['boughs']]);lo,hi=P[:,2].min(),P[:,2].max();R=np.percentile(np.hypot(P[:,0],P[:,1]),95)+.5;cz=lo+(hi-lo)*(.35 if m['kind']=='conifer' else .5);rz=(hi-lo)/2
 def f(n,p):
  r=p@right;t=p@to;up=(p[...,2]-cz)/rz;local=R*(np.clip((hi-p[...,2])/(hi-lo),.08,1) if m['kind']=='conifer' else 1);o=np.stack([r/local,up*(.45 if m['kind']=='conifer' else .9)+.22,np.maximum(.15,t/local+.25)],-1);o/=np.linalg.norm(o,axis=-1,keepdims=True)
  g=np.stack([n@right,n[...,2],n@to],-1);g*=np.where(g[...,2:3]<0,-1,1);v=o+g*.55;return v/np.maximum(1e-6,np.linalg.norm(v,axis=-1,keepdims=True))
 return f
def flat(n,p):
 g=n*np.where(n[...,2:3]<0,-1,1);g=g+np.array([0,0,.35]);return g/np.maximum(1e-6,np.linalg.norm(g,axis=-1,keepdims=True))
def sheet(tiles,w,h,columns):
 rows=math.ceil(len(tiles)/columns);C=np.zeros((rows*h,columns*w,3));S=np.zeros_like(C);S[...,:2]=.5
 for i,(c,n,a) in enumerate(tiles):
  y,x=i//columns*h,i%columns*w;C[y:y+h,x:x+w]=c;S[y:y+h,x:x+w,0]=n[...,0]*.5+.5;S[y:y+h,x:x+w,1]=n[...,1]*.5+.5
  edge=np.ones_like(a);edge[:1]=edge[-1:]=0;edge[:,:1]=edge[:,-1:]=0;S[y:y+h,x:x+w,2]=a*edge
 return C,S
files={}
def save(name,img,**k):
 p=os.path.join(OUT,name);img.save(p,**k);b=open(p,'rb').read();h=hashlib.sha256(b).hexdigest();stem,ext=name.rsplit('.',1);final=f'{stem}-{h[:16]}.{ext}';os.replace(p,os.path.join(OUT,final));files[stem]=dict(url='/art/trees/'+final,bytes=len(b),sha256=h,**({'width':img.width,'height':img.height}))
def pictures(name,C,S):
 for half in(False,True):
  a,b=C,S
  if half: a=(C[::2,::2]+C[1::2,::2]+C[::2,1::2]+C[1::2,1::2])/4;b=(S[::2,::2]+S[1::2,::2]+S[::2,1::2]+S[1::2,1::2])/4
  pre='half-' if half else '';save(f'{pre}{name}-colour.webp',Image.fromarray((np.clip(a,0,1)**(1/2.2)*255+.5).astype(np.uint8)),quality=88,method=6);save(f'{pre}{name}-shape.webp',Image.fromarray((np.clip(b,0,1)*255+.5).astype(np.uint8)),quality=84,method=6)
for f in glob.glob(OUT+'/*'): os.remove(f)
farTiles=[tile(f'{IN}/{n}.exr',*FAR,crown(m,v)) for n,m,v in far];pictures('far',*sheet(farTiles,*FAR,FAR_COLUMNS))
nearTiles=[tile(f'{IN}/{n}.exr',NEAR,NEAR,flat) for n,m in near];pictures('near',*sheet(nearTiles,NEAR,NEAR,NEAR_COLUMNS))
# Shadows: one silhouette a species, then the bare ones, 8 across, 64 x 128.
shadows=[farTiles[i*2][2] for i in range(len(meta))]+[farTiles[len(meta)*2+j*2][2] for j in range(len(bare))];SW,SH=64,128;rows=math.ceil(len(shadows)/8);sh=np.zeros((rows*SH,8*SW,4),np.uint8);sh[...,:3]=255
for i,a in enumerate(shadows): sh[i//8*SH:(i//8+1)*SH,i%8*SW:(i%8+1)*SW,3]=np.clip(np.asarray(Image.fromarray(a.astype(np.float32)).resize((SW,SH),Image.BOX))*1.35*255,0,255)
save('shadow.webp',Image.fromarray(sh),lossless=True)
# Near models. A vertex: position 3 f32; normal 3 i8 + bark kind; uv 2 u16; part, shade, sway, 0 (u8).
def norm(v): return v/np.maximum(1e-9,np.linalg.norm(v,axis=-1,keepdims=True))
class Model:
 def __init__(s): s.p=[];s.n=[];s.u=[];s.x=[];s.i=[];s.c=0
 def grid(s,P,N,U,X,flip=False):
  r,c=P.shape[:2];s.p.append(P.reshape(-1,3));s.n.append(N.reshape(-1,3));s.u.append(U.reshape(-1,2));s.x.append(X.reshape(-1,3));i=np.arange(r*c).reshape(r,c)+s.c
  a,b,d,e=i[:-1,:-1],i[:-1,1:],i[1:,:-1],i[1:,1:];s.i.append(np.stack([a,b,e,a,e,d],-1).reshape(-1,3));s.c+=r*c
def tube(m,path,r,sides,bark,sway):
 path=np.array(path);r=np.array(r);t=norm(np.gradient(path,axis=0));ref=np.where(np.abs(t[:,2:3])<.9,[[0,0,1.]],[[1.,0,0]]);a=norm(np.cross(t,ref));b=np.cross(t,a);an=np.linspace(0,2*np.pi,sides+1);d=a[:,None]*np.cos(an)[None,:,None]+b[:,None]*np.sin(an)[None,:,None]
 L=np.concatenate([[0],np.cumsum(np.linalg.norm(np.diff(path,axis=0),axis=1))]);U=np.stack(np.broadcast_arrays(np.linspace(0,1,sides+1)[None,:],(L/30)[:,None]),-1);X=np.stack(np.broadcast_arrays(np.zeros((1,1)),np.full((1,1),1. if sway==0 else .62),np.linspace(0,1,len(path))[:,None]*sway,),-1);m.grid(path[:,None]+d*r[:,None,None],d,U,np.broadcast_to(X,(len(path),sides+1,3)))
blob=bytearray();models=[]
def bough_axes(b):
 ca,sa,cp,sp=math.cos(b['az']),math.sin(b['az']),math.cos(b['pitch']),math.sin(b['pitch']);x=np.array([ca*cp,sa*cp,sp]);y=np.array([-sa,ca,0.]);z=np.cross(x,y);cr,sr=math.cos(b['roll']),math.sin(b['roll']);y,z=y*cr+z*sr,z*cr-y*sr
 return x,(-y if b['flip'] else y),z
for spec in meta:
 m=Model();P=np.array([b['at'] for b in spec['boughs']]);lo,hi=P[:,2].min(),P[:,2].max();cen=np.array([0,0,(lo+hi)/2]);R=max(.5,np.percentile(np.hypot(P[:,0],P[:,1]),95))
 for k,t in enumerate(spec['trunk']):
  big=k==0 and spec['kind']!='shrub';n=len(t['path']);
  if big: tube(m,t['path'],t['r'],9,spec['bark'],.0)
  elif n>=4: tube(m,t['path'],t['r'],5,spec['bark'],.15)
  else: tube(m,[t['path'][0],t['path'][-1]],[t['r'][0],t['r'][-1]],3,spec['bark'],.3)
 for b in spec['boughs']:
  at=np.array(b['at']);L=b['L']
  if 'az' in b:
   x,y,z=bough_axes(b);xs=np.array([0,.3,.62,1.])*(spec['span']-.01);half=spec['half'];ys=np.array([-1,0,1.]);drop=.16 if spec['kind']=='conifer' else .25
   g=np.minimum(xs,1.2);lift=-b['droop']*g*g*1.6+b['curl']*.55*np.maximum(0,g-.35)**2*1.6;run=g*(1-abs(b['droop'])*.12*g)
   V=at+(x*run[:,None,None]+y*(ys*half)[None,:,None]*.97+z*(lift[:,None]-np.abs(ys)[None,:]*half*drop)[...,None])*L;out=norm(V-np.array([0,0,1.])*V[...,2:3]+1e-6)
   N=norm(z*.75+out*.55+np.array([0,0,.35])+y*(ys*.35)[None,:,None]);U=np.stack(np.broadcast_arrays((xs/spec['span'])[:,None],(.5+ys*.5)[None,:]),-1);h=(at[2]-lo)/(hi-lo+.01)
   X=np.stack(np.broadcast_arrays(np.ones((1,1)),(.5+.5*np.clip(xs*1.15,0,1))[:,None],(xs*(.35+.65*h))[:,None]),-1);m.grid(V,N,U,np.broadcast_to(X,V.shape))
  else:
   up=np.array(b['up']);q=norm(np.cross(up,[math.cos(b['yaw']),math.sin(b['yaw']),.01]));w=np.cross(up,q);size=.68*L;depth=np.clip(np.linalg.norm((at-cen)/[R,R,(hi-lo)/2+.5]),0,1)
   for ax,ay,off in((q,w,.1),(q,up,.0),(w,up,.0)):
    s=np.array([-1,1.]);k=1. if ay is w else .82;V=at+up*off*L+(ax*s[None,:,None]+ay*s[:,None,None]*k)*size;N=norm(norm((V-cen)/[R,R,(hi-lo)/2])*.8+up*.5+np.array([0,0,.25]));U=np.stack(np.meshgrid(s*.5+.5,s*.5+.5),-1);X=np.broadcast_to([1.,.45+.55*depth,.25+.6*depth],(2,2,3));m.grid(V,N,U,X)
 p=np.concatenate(m.p).astype('<f4');n=np.clip(np.concatenate(m.n)*127,-127,127).astype('i1');u=np.clip(np.concatenate(m.u)*65535,0,65535).astype('<u2');x=np.clip(np.concatenate(m.x)*255,0,255).astype('u1');i=np.concatenate(m.i).astype('<u2');assert len(p)<65536
 # Blender's z is up; the game's y is.
 v=np.zeros(len(p),dtype=[('p','<f4',3),('n','i1',3),('b','u1'),('u','<u2',2),('x','u1',4)]);v['p']=p[:,[0,2,1]];v['n']=n[:,[0,2,1]];v['b']=spec['bark'];v['u']=u;v['x'][:,:3]=x;at=len(blob);blob+=v.tobytes();ia=len(blob);blob+=i.tobytes();blob+=b'\0'*(-len(blob)%4);models.append(dict(vertices=[at,len(v)],indices=[ia,i.size]))
b=bytes(blob);h=hashlib.sha256(b).hexdigest();open(f'{OUT}/near-{h[:16]}.bin','wb').write(b);files['near-models']=dict(url=f'/art/trees/near-{h[:16]}.bin',bytes=len(b),sha256=h)
table=[dict(key=m['key'],widthM=round(m['frame'],3),heightM=m['tall'],bark=[round(v,4) for v in m['barkColour']],bare=(bare.index(m['index']) if m['index'] in bare else None),bough=place[f"bough-{m['tile']:02d}"],bareBough=place.get(f"bare-bough-{m['tile']:02d}"),**models[i]) for i,m in enumerate(meta)]
def ts(v): return json.dumps(v,separators=(',',':')).replace('"key"','key')
open(MODULE,'w').write("// Generated by tools/art/trees/pack_trees.py from the project's own tree models. Do not edit.\nexport const TREE_FILES="+json.dumps(files,indent=1)+" as const;\nexport const TREE_SHEET={gain:%g,farTile:[%d,%d],farColumns:%d,farRows:%d,nearTile:%d,nearColumns:%d,nearRows:%d,shadowColumns:8,shadowRows:%d,species:%d,bare:%d} as const;\n"%(GAIN,*FAR,FAR_COLUMNS,math.ceil(len(far)/FAR_COLUMNS),NEAR,NEAR_COLUMNS,math.ceil(len(near)/NEAR_COLUMNS),rows,len(meta),len(bare))+"/** One row a species, first those of FOLIAGE_SPECIES in their order: size of its picture, bark colour, its place among the bare trees, and its near model's bytes. */\nexport const TREE_TABLE:readonly {readonly key:string;readonly widthM:number;readonly heightM:number;readonly bark:readonly number[];readonly bare:number|null;/** Tiles of its bough in the near sheet, in leaf and bare. */readonly bough:number;readonly bareBough:number|null;readonly vertices:readonly [number,number];readonly indices:readonly [number,number]}[]="+json.dumps(table,indent=1)+";\n")
print(json.dumps({k:v['bytes'] for k,v in files.items()}),[m['indices'][1]//3 for m in models])
