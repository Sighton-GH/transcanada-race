"""Makes the rock face: 6 m of broken bedrock, repeating without a seam, worked out from numbers (no scan, no download).

Blocks split along joints in three sizes; ledges catch light, joints hold shade, lichen and rust stain the old faces.
  python build_rock.py OUT        writes OUT/rock.npz (colour, linear) for pack_ground.py
"""
import sys, os
import numpy as np
OUT=sys.argv[1];N=1024;rng=np.random.default_rng(12);yy,xx=np.mgrid[0:N,0:N]/N
def noise(period,seed):
 r=np.random.default_rng(seed);g=r.random((period,period));u,v=xx*period,yy*period;i,j=u.astype(int),v.astype(int);f,h=u-i,v-j;f=f*f*(3-2*f);h=h*h*(3-2*h);a=lambda p,q:g[q%period,p%period];return (a(i,j)*(1-f)+a(i+1,j)*f)*(1-h)+(a(i,j+1)*(1-f)+a(i+1,j+1)*f)*h
def fractal(p,s,o=5): return sum(noise(p*2**k,s+k)*.5**k for k in range(o))/sum(.5**k for k in range(o))
bend=((fractal(4,1)-.5)*.16+(fractal(24,5)-.5)*.022,(fractal(4,31)-.5)*.16+(fractal(24,35)-.5)*.022)
def blocks(nx,ny,seed,tilt):
 """Each pixel belongs to its nearest cell, whose face is a tilted plane; also returns how near the joint is."""
 r=np.random.default_rng(seed);px=(np.arange(nx)[None,:]+r.random((ny,nx)))/nx;py=(np.arange(ny)[:,None]+r.random((ny,nx)))/ny;lift=r.random((ny,nx));tx=r.normal(0,tilt,(ny,nx));ty=r.normal(0,tilt,(ny,nx))+tilt*.6
 X=(xx+bend[0])%1;Y=(yy+bend[1])%1;ci=np.floor(X*nx).astype(int);cj=np.floor(Y*ny).astype(int);best=np.full((N,N),9.);second=best.copy();H=np.zeros((N,N))
 for dj in(-1,0,1):
  for di in(-1,0,1):
   i,j=(ci+di)%nx,(cj+dj)%ny;ox=X-px[j,i];oy=Y-py[j,i];ox-=np.round(ox);oy-=np.round(oy);d=np.hypot(ox*nx,oy*ny);h=lift[j,i]+(ox*nx)*tx[j,i]+(oy*ny)*ty[j,i];k=d<best;second=np.where(k,best,np.minimum(second,d));H=np.where(k,h,H);best=np.where(k,d,best)
 return H,second-best
h1,e1=blocks(4,6,2,.8);h2,e2=blocks(9,15,3,1.1);h3,e3=blocks(23,31,4,1.2);grit=fractal(16,60,6);rough=fractal(6,200,7)
height=h1*.34+h2*.16*(.3+1.2*fractal(5,9))+h3*.055*(1.6*fractal(7,19))+grit*.12+rough*.5;gy,gx=np.gradient(np.pad(height,8,'wrap'));gx=gx[8:-8,8:-8]*N/6;gy=gy[8:-8,8:-8]*N/6
n=np.stack([-gx,-gy,np.ones_like(gx)],-1);n/=np.linalg.norm(n,axis=-1,keepdims=True);light=np.clip(n@(np.array([-.25,-.62,.74])/1.0),0,1.2)
def blur(a,k):
 f=np.fft.fftfreq(N)[:,None]**2+np.fft.fftfreq(N)[None,:]**2;return np.real(np.fft.ifft2(np.fft.fft2(a)*np.exp(-f*2*(np.pi*k)**2)))
hollow=np.clip((blur(height,14)-height)*4.5,0,.55)+np.clip((blur(height,4)-height)*5,0,.35)
part=lambda k,s:np.clip((fractal(k,s)-.42)*5,0,1);joint=1-.5*np.exp(-(e1/.035)**2)*part(6,301)-.3*np.exp(-(e2/.05)**2)*part(9,321)
tone=(.62+.5*fractal(6,80))*(.9+.2*grit)*(.16+1.12*light**1.25)*(1-hollow)*np.clip(joint,.25,1)
rust=np.clip((fractal(5,120)-.55)*4,0,1)[...,None]*.4;lichen=np.clip((fractal(20,140)-.62)*7,0,1)[...,None]*.45*np.clip(light,0,1)[...,None]
c=tone[...,None]*np.array([1.,.985,.95]);c=c*(1-rust)+c*np.array([1.18,.86,.6])*rust;c=c*(1-lichen)+tone[...,None]*np.array([.86,.96,.66])*lichen
c=c/c.mean()*.30;print('rock mean',c.mean((0,1)),'max',c.max());np.savez_compressed(os.path.join(OUT,'rock.npz'),colour=c.astype(np.float32))
