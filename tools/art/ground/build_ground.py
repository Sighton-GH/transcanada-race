"""Makes the verge: original grass, weeds and fallen leaves, grown and drawn here, nothing downloaded.

- meadow: 3 m of unmown grass from straight above, repeating without a seam (colour, height, shade);
- tufts: eight upright cards (long grass green, mixed and straw, seed heads, dock and other weeds, daisies, lupins and vetch, low clover, dead stalks);
- leaves: 1.5 m of fallen leaves from above, repeating, with gaps.

  python build_ground.py OUT ; then pack_ground.py packs OUT into public/art/ground.
"""
import bpy, sys, math, os
import numpy as np
OUT=sys.argv[1];os.makedirs(OUT,exist_ok=True);ONLY=sys.argv[2].split(',') if len(sys.argv)>2 else ['meadow','tufts','leaves']
def rgb(r,g,b): return np.array([r,g,b],float)
def norm(v): return v/np.maximum(1e-9,np.linalg.norm(v,axis=-1,keepdims=True))
class Mesh:
 def __init__(s): s.v=[];s.f=[];s.c=[];s.n=0
 def add(s,v,f,c): s.v.append(v);s.f.append(f+s.n);s.c.append(c);s.n+=len(v)
 def build(s,name):
  v=np.concatenate(s.v).astype(np.float32);f=np.concatenate(s.f).astype(np.int32);c=np.concatenate(s.c).astype(np.float32);m=bpy.data.meshes.new(name);m.vertices.add(len(v));m.vertices.foreach_set('co',v.ravel());m.loops.add(f.size);m.loops.foreach_set('vertex_index',f.ravel());m.polygons.add(len(f));m.polygons.foreach_set('loop_start',np.arange(0,f.size,3,dtype=np.int32));a=m.color_attributes.new('tone','FLOAT_COLOR','POINT');a.data.foreach_set('color',np.concatenate([c,np.ones((len(c),1),np.float32)],1).ravel());m.update();return m
def blades(m,rng,base,h,lean,az,width,root,tip,seg=5,kink=0.):
 """Curved blades: base (n,3), height, how far the tip leans over, direction, width at the root, colours (n,3)."""
 n=len(base);t=np.linspace(0,1,seg+1);d=np.stack([np.cos(az),np.sin(az),0*az],1);side=np.stack([-np.sin(az),np.cos(az),0*az],1);turn=rng.random(n)*2*np.pi;w=norm(side*np.cos(turn)[:,None]+d*np.sin(turn)[:,None])
 P=base[:,None]+d[:,None]*((lean[:,None]*t**1.9))[...,None]+np.array([0,0,1.])*(h[:,None]*(t-.18*(lean/np.maximum(h,.01))[:,None]*t**2.4))[...,None]
 W=(width[:,None]*(1-t**2.2)*.5+.0002)[...,None]*w[:,None];V=np.stack([P-W,P+W],2).reshape(n*(seg+1)*2,3);i=np.arange(n)[:,None,None]*(seg+1)*2+np.arange(seg)[None,:,None]*2;f=np.concatenate([i+[0,1,3],i+[0,3,2]],2).reshape(-1,3)
 C=(root[:,None]*(1-t)[None,:,None]+tip[:,None]*t[None,:,None]);m.add(V,f,np.repeat(C.reshape(-1,3),2,0))
def leafy(m,rng,at,size,colour,up,kind='oval'):
 """Small flat leaves or petals at points."""
 n=len(at);shape={'oval':np.array([[0,-.5],[.24,-.2],[.27,.1],[0,.55],[-.27,.1],[-.24,-.2]]),'petal':np.array([[0,0],[.16,.3],[.13,.55],[0,.62],[-.13,.55],[-.16,.3]]),'maple':None}[kind]
 if kind=='maple':
  a=np.radians([-90,-60,-35,-5,12,34,52,70,90,110,128,146,168,185,215,240]);r=np.array([.12,.42,.45,.95,.42,.98,.5,.8,1.05,.8,.5,.98,.42,.95,.45,.42]);shape=np.stack([np.cos(a)*r*.55,np.sin(a)*r*.55+.1],1)
 k=len(shape);x=norm(np.cross(up,rng.normal(size=(n,3))));y=np.cross(up,x);V=at[:,None]+(x[:,None]*shape[None,:,:1]+y[:,None]*shape[None,:,1:])*size[:,None,None];V=V+up[:,None]*(np.abs(shape[None,:,:1])*.25*size[:,None,None]);V=np.concatenate([at[:,None],V],1).reshape(-1,3)
 f=np.concatenate([np.stack([np.arange(n)*(k+1),np.arange(n)*(k+1)+1+j,np.arange(n)*(k+1)+1+(j+1)%k],1) for j in range(k)]);m.add(V,f,np.repeat(colour,k+1,0))
def material():
 m=bpy.data.materials.new('g');m.use_nodes=True;nt=m.node_tree;nt.nodes.clear();a=nt.nodes.new('ShaderNodeAttribute');a.attribute_name='tone';d=nt.nodes.new('ShaderNodeBsdfDiffuse');o=nt.nodes.new('ShaderNodeOutputMaterial');nt.links.new(a.outputs['Color'],d.inputs['Color']);nt.links.new(d.outputs[0],o.inputs['Surface']);return m
def render(mesh,name,w,h,ortho,top,centre=(0,0),ao=.25,samples=48):
 mesh.materials.append(material());s=bpy.context.scene;s.collection.objects.link(bpy.data.objects.new('m',mesh));s.render.engine='CYCLES';s.cycles.device='CPU';s.cycles.samples=samples;s.cycles.use_denoising=False;s.cycles.max_bounces=0;s.render.film_transparent=True;s.render.resolution_x=w;s.render.resolution_y=h;s.render.resolution_percentage=100;s.render.threads_mode='FIXED';s.render.threads=int(os.environ.get('THREADS','2'))
 if not s.world: s.world=bpy.data.worlds.new('w')
 s.world.light_settings.distance=ao;v=s.view_layers[0];v.use_pass_diffuse_color=True;v.use_pass_normal=True;v.use_pass_ambient_occlusion=True;v.use_pass_position=True
 c=bpy.data.cameras.new('c');c.type='ORTHO';c.ortho_scale=ortho;c.clip_end=100;o=bpy.data.objects.new('c',c);s.collection.objects.link(o);s.camera=o
 if top: o.location=(centre[0],centre[1],20)
 else: o.location=(centre[0],-20,centre[1]);o.rotation_euler=(math.pi/2,0,0)
 s.render.image_settings.media_type='MULTI_LAYER_IMAGE';s.render.image_settings.file_format='OPEN_EXR_MULTILAYER';s.render.image_settings.color_depth='32';s.render.filepath=os.path.join(OUT,name+'.exr');bpy.ops.render.render(write_still=True);print('DONE',name,flush=True)
def clear(): bpy.ops.wm.read_factory_settings(use_empty=True)
GREEN=rgb(.05,.085,.016);BRIGHT=rgb(.105,.15,.03);OLIVE=rgb(.13,.14,.045);STRAW=rgb(.34,.26,.12);PALE=rgb(.42,.34,.18);BROWN=rgb(.13,.075,.035)
def tones(rng,n,straw):
 """Root and tip colours of blades: `straw` is the share of dead ones."""
 u=rng.random((n,1));v=rng.random((n,1));dead=(rng.random((n,1))<straw).astype(float);live=GREEN*(1-u)+BRIGHT*u;tip=live*(1-v*.55)+OLIVE*v*.55;dry=STRAW*(1-v)+PALE*v
 return (live*.75)*(1-dead)+dry*.7*dead,tip*1.15*(1-dead)+dry*dead
if 'meadow' in ONLY:
 clear();rng=np.random.default_rng(5);S=3.;n=52000;m=Mesh();P=rng.random((n,2))*S;cl=np.sin(P[:,0]*2*np.pi/S*2+1)*np.sin(P[:,1]*2*np.pi/S*2)+np.sin(P[:,0]*2*np.pi/S*5)*np.sin(P[:,1]*2*np.pi/S*4+2)*.6
 h=(.13+.12*rng.random(n))*(1+.28*cl);az=rng.random(n)*2*np.pi;az=np.where(rng.random(n)<.45,.7+rng.normal(0,.6,n),az);lean=h*(.35+.75*rng.random(n));root,tip=tones(rng,n,.28+.12*np.clip(cl[:,None],-1,1)*0+.0)
 for ox in(-S,0,S):
  for oy in(-S,0,S):
   k=(P[:,0]+ox>-.35)&(P[:,0]+ox<S+.35)&(P[:,1]+oy>-.35)&(P[:,1]+oy<S+.35)
   if k.any(): blades(m,np.random.default_rng(9),np.stack([P[k,0]+ox,P[k,1]+oy,0*P[k,0]],1),h[k],lean[k],az[k],np.full(k.sum(),.0062),root[k],tip[k],4)
 m.add(np.array([[-1,-1,0],[S+1,-1,0],[S+1,S+1,0],[-1,S+1,0]],float),np.array([[0,1,2],[0,2,3]]),np.tile(rgb(.055,.042,.024),(4,1)));render(m.build('m'),'meadow',1024,1024,S,True,(S/2,S/2),.12,40)
if 'tufts' in ONLY:
 for kind in range(8):
  clear();rng=np.random.default_rng(40+kind);m=Mesh();W=1.;n=[420,420,380,150,240,240,220,120][kind];x=rng.normal(0,.21,n)*W;y=rng.normal(0,.12,n);x=np.clip(x,-.42,.42);base=np.stack([x,y,0*x],1);tall=[.62,.66,.7,.3,.34,.36,.2,.3][kind];h=tall*(.45+.55*rng.random(n))*(1-1.1*np.abs(x))
  az=np.where(x>0,0,np.pi)+rng.normal(0,.9,n);lean=h*(.18+.5*rng.random(n))*(1+.6*np.abs(x)/.4);lean=np.minimum(lean,.47-np.abs(x)*.75);lean=np.maximum(lean,.01);root,tip=tones(rng,n,[.14,.5,.92,.3,.2,.2,.1,1][kind]);blades(m,rng,base,h,lean,az,np.full(n,.0085 if kind<3 else .0075),root,tip,6)
  if kind in(1,2): # Seed heads.
   k=46;x=rng.normal(0,.19,k).clip(-.38,.38);hh=.6+.28*rng.random(k);aa=rng.random(k)*6.28;ll=.06+.1*rng.random(k);b=np.stack([x,rng.normal(0,.1,k),0*x],1);c=np.tile(PALE*.9,(k,1));blades(m,rng,b,hh,ll,aa,np.full(k,.004),c*.8,c,6)
   for j in range(9):
    t=1-j*.018;p=b+np.stack([np.cos(aa),np.sin(aa),0*aa],1)*(ll*t**1.9)[:,None]+np.array([0,0,1.])*(hh*(t-.18*ll/hh*t**2.4))[:,None];blades(m,rng,np.repeat(p,3,0),np.full(k*3,.04),np.full(k*3,.03),rng.random(k*3)*6.28,np.full(k*3,.006),np.tile(PALE*.85,(k*3,1)),np.tile(PALE,(k*3,1)),2)
  if kind in(3,7): # Dock and other weeds with rust-brown heads, or their dead stalks.
   for i in range(9 if kind==3 else 7):
    x0=rng.uniform(-.3,.3);H0=.5+.35*rng.random();b=np.array([[x0,rng.normal(0,.06),0]]);c=np.array([BROWN*1.3 if kind==7 else rgb(.11,.09,.035)]);blades(m,rng,np.repeat(b,3,0),np.full(3,H0),np.full(3,.05),np.full(3,rng.random()*6.28),np.full(3,.009),np.repeat(c,3,0),np.repeat(c,3,0),5)
    k=150;z=H0*(.5+.46*rng.random(k));r=.035*(1.1-(z/H0));p=np.stack([x0+rng.normal(0,1,k)*r+.02,rng.normal(0,1,k)*r,z],1);leafy(m,rng,p,np.full(k,.026),np.tile(BROWN if kind==3 else BROWN*.8,(k,1))*(.7+.7*rng.random((k,1))),norm(rng.normal(size=(k,3))))
    if kind==3: k=9;p=np.stack([x0+rng.normal(0,.09,k),rng.normal(0,.06,k),.05+.22*rng.random(k)],1);leafy(m,rng,p,.16+.08*rng.random(k),np.tile(rgb(.06,.1,.022),(k,1))*(.8+.5*rng.random((k,1))),norm(rng.normal(0,.5,(k,3))+[0,-.5,.6]))
  if kind==4: # Oxeye daisies.
   for i in range(17):
    q=np.array([rng.uniform(-.34,.34),rng.normal(0,.09),.3+.24*rng.random()]);blades(m,rng,np.array([[q[0]*.85,q[1],0]]),np.array([q[2]]),np.array([abs(q[0]*.15)+.01]),np.array([0. if q[0]>0 else np.pi]),np.array([.005]),GREEN[None],GREEN[None]*1.4,4);k=15;a=np.arange(k)/k*6.283;up=norm(np.array([rng.normal(0,.35),-.55,.8]));e=norm(np.cross(up,[1,0,.1]));g=np.cross(up,e);dirs=e*np.cos(a)[:,None]+g*np.sin(a)[:,None]
    tri=np.stack([q+dirs*.006,q+dirs*.03+np.cross(up,dirs)*.0065,q+dirs*.034,q+dirs*.03-np.cross(up,dirs)*.0065],1);m.add(tri.reshape(-1,3),(np.arange(k)[:,None]*4+np.array([[0,1,2,0,2,3]])).reshape(-1,3),np.tile(rgb(.78,.78,.74),(k*4,1)));t=q+up*.004+(e*np.cos(a)[:,None]+g*np.sin(a)[:,None])*.011;m.add(np.concatenate([[q+up*.008],t]),np.stack([np.zeros(k,int),np.arange(k)+1,(np.arange(k)+1)%k+1],1),np.tile(rgb(.75,.45,.03),(k+1,1)))
  if kind==5: # Lupins and vetch.
   for i in range(12):
    x0=rng.uniform(-.32,.32);H0=.36+.24*rng.random();c=np.array([[rgb(.16,.09,.42),rgb(.28,.12,.4),rgb(.12,.12,.45)][i%3]]);blades(m,rng,np.array([[x0,0,0.]]),np.array([H0]),np.array([.02]),np.array([0.]),np.array([.006]),GREEN[None],GREEN[None],4);k=70;z=H0*(.55+.45*rng.random(k));r=.022*(1.25-z/H0);p=np.stack([x0+.012+rng.normal(0,1,k)*r,rng.normal(0,1,k)*r,z],1);leafy(m,rng,p,np.full(k,.021),np.repeat(c,k,0)*(.7+.8*rng.random((k,1))),norm(rng.normal(size=(k,3))+[0,-.5,.3]))
  if kind==6: # Clover and low leaves, a few dandelions.
   k=520;p=np.stack([rng.normal(0,.22,k).clip(-.44,.44),rng.normal(0,.12,k),.03+.13*rng.random(k)],1);leafy(m,rng,p,.028+.02*rng.random(k),(rgb(.045,.09,.02)*(1-rng.random((k,1)))+rgb(.1,.16,.035)*rng.random((k,1))),norm(rng.normal(0,.35,(k,3))+[0,-.2,.9]));k=60;q=np.array([[x,0,z] for x,z in zip(rng.uniform(-.36,.36,6),.14+.1*rng.random(6))]);p=np.repeat(q,10,0)+rng.normal(0,.007,(k,3));leafy(m,rng,p,np.full(k,.02),np.tile(rgb(.75,.5,.03),(k,1)),norm(rng.normal(0,.4,(k,3))+[0,-.6,.7]))
  render(m.build('m'),f'tuft-{kind}',512,512,1.,False,(0,.49),.18,48)
if 'leaves' in ONLY:
 clear();rng=np.random.default_rng(77);S=1.5;m=Mesh();n=230;P=rng.random((n,2))*S;sz=np.where(rng.random(n)<.35,.15+.07*rng.random(n),.05+.03*rng.random(n));up=norm(rng.normal(0,.28,(n,3))+[0,0,1]);u=rng.random((n,1));col=(rgb(.5,.3,.05)*(1-u)+rgb(.42,.16,.04)*u)*(.55+.7*rng.random((n,1)));col=np.where(rng.random((n,1))<.3,rgb(.2,.12,.055)*(.7+.5*rng.random((n,1))),col);z=.005+np.arange(n)*.0004
 for big in(True,False):
  k0=(sz>.12)==big
  for ox in(-S,0,S):
   for oy in(-S,0,S):
    k=k0&(P[:,0]+ox>-.2)&(P[:,0]+ox<S+.2)&(P[:,1]+oy>-.2)&(P[:,1]+oy<S+.2)
    if k.any():
     for i in np.flatnonzero(k): leafy(m,np.random.default_rng(i),np.array([[P[i,0]+ox,P[i,1]+oy,z[i]]]),sz[i:i+1],col[i:i+1],up[i:i+1],'maple' if big else 'oval')
 render(m.build('m'),'leaves',1024,1024,S,True,(S/2,S/2),.05,48)
