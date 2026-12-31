// SPDX-License-Identifier: GPL-3.0-or-later
// Positions are CSS pixels. All colour outputs are premultiplied.
const vertex = `#version 300 es
precision highp float;
in vec2 aPosition;
in vec4 aRect;
in vec4 aStyle;
uniform vec4 uView;
uniform float uBottom;
uniform vec4 uParams;
out vec2 vLocal;
flat out vec4 vStyle;
flat out vec2 vSize;
vec3 rgb(float packedColor) {
  return mod(floor(packedColor / vec3(65536.,256.,1.)),256.) / 255.;
}
void project(vec2 origin,vec2 size,float pad) {
  vSize=size;
  vStyle=aStyle;
  vLocal=aPosition*(size+2.*pad)-pad;
  // Clip in the vertex stage so the shared keyboard stays clear without
  // a separate stencil pass. Local coordinates still describe the full bar.
  if(uBottom>0.) vLocal.y=min(vLocal.y,uBottom-origin.y);
  gl_Position=vec4((origin+vLocal)/uView.xy*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
}
`
const fragment = `#version 300 es
precision highp float;
in vec2 vLocal;
flat in vec4 vStyle;
flat in vec2 vSize;
out vec4 pixel;
`

export const noteShader = {
  vertex: vertex + `
uniform float uHaloPass;
flat out vec3 vHue;
flat out vec3 vHalo;
flat out vec2 vLight;
flat out vec2 vShape;
void main() {
  float bottom=uParams.x+(uView.z-aRect.y)*uView.w;
  float h=aRect.w*uView.w;
  // Reverse trails store the attack and release relative to the scene clock.
  if(uParams.z>.5) {
    bottom=uParams.x-max(0.,uView.z-aRect.w)*uView.w;
    h=max(8.,bottom-uParams.x+(uView.z-aRect.y)*uView.w);
  }
  float pad=mod(aStyle.w,32.);
  if(uHaloPass>.5 && pad==0.) { gl_Position=vec4(2.,2.,0.,1.); return; }
  // Align both stationary sides in both passes. Leave the scrolling axis
  // continuous and keep the same bounds when a note starts sounding.
  vec2 sides=vec2(aRect.x,aRect.x+aRect.z);
  if(uParams.y>.5 && aRect.z*uParams.w>=4.)
    sides=floor(sides*uParams.w+.5)/uParams.w;
  project(vec2(sides.x,bottom-h),vec2(sides.y-sides.x,max(4.,h)),uHaloPass>.5 ? pad : .65);
  vShape=vec2(min(min(vSize.x*.24,.5*vSize.y),5.),pad);
  vLight=vec2(uParams.y,clamp(1.-(uParams.x-bottom)/96.,0.,1.));
  if(uHaloPass>.5) {
    vHalo=rgb(aStyle.y);
    return;
  }
  vec3 c=rgb(aStyle.x);
  float hi=max(max(c.r,c.g),c.b), lo=min(min(c.r,c.g),c.b);
  float d=hi-lo;
  float s=clamp(d/max(.0001,1.-abs(hi+lo-1.))/.72,0.,1.);
  vHue=((c-lo)/max(d,.0001)-.5)*s;

}`,
  fragment: fragment + `
uniform float uHaloPass;
flat in vec3 vHue;
flat in vec3 vHalo;
flat in vec2 vLight;
flat in vec2 vShape;
vec3 hsl(float s,float l){return vec3(l)+vHue*(s*(1.-abs(2.*l-1.)));}
void main() {
  vec2 halfSize=.5*vSize;
  float radius=vShape.x;
  vec2 q=abs(vLocal-halfSize)-halfSize+radius;
  float d=length(max(q,0.))+min(max(q.x,q.y),0.)-radius;
  float pad=vShape.y;
  // Both passes use the same signed distance, including the rounded caps.
  // Draw light beneath every note, never inside the emitting silhouette.
  if(uHaloPass>.5) {
    if(d<0. || d>=pad) discard;
    float falloff=1.-d/pad;
    float f2=falloff*falloff;
    float glow=vStyle.z<0. ? .8*f2*f2 : (.21+.07*vLight.y)*f2;
    glow*=abs(vStyle.z);
    pixel=vec4(vHalo*glow,glow);
    return;
  }
  float aa=max(.25,.5*fwidth(d));
  if(d>=aa) discard;
  float body=(1.-smoothstep(-aa,aa,d))*abs(vStyle.z);
  bool markArea=vStyle.w>=32. && vLocal.y>=vSize.y-10.;
  float x=clamp(vLocal.x/vSize.x,0.,1.);
  vec3 edge=hsl(.72,.66), left=hsl(.82,.6), right=hsl(.78,.51);
  vec3 mid=hsl(vStyle.z<0.?.88:.82,vStyle.z<0.?.47:.31);
  vec3 fill=mix(left,right,clamp((x-.14)/.76,0.,1.));
  if(vLight.x>.5) fill=x<.54 ? mix(left,mid,clamp((x-.14)/.40,0.,1.))
                                   : mix(mid,right,clamp((x-.54)/.36,0.,1.));
  if(x<.14) fill=mix(edge,left,x/.14);
  if(x>.90) fill=mix(right,edge,(x-.90)*10.);
  if(pad>0.) {
    float rim=min(1.,min(vSize.x,vSize.y)*.14);
    float outline=smoothstep(-rim-aa,-rim+aa,d);
    float highlight=smoothstep(-1.7*rim-aa,-1.7*rim+aa,d)*(1.-outline);
    if(vStyle.z<0.) fill=mix(fill,vec3(1.),.23*highlight)*(1.-.36*outline);
    else fill=mix(fill,vec3(1.),.40*highlight)*(1.-.68*outline);
  }
  pixel=vec4(fill*body,body);
  if(markArea) {
    float inset=min(radius,min(halfSize.x-.5,halfSize.y-1.));
    float high=min(4.,vSize.y-2.*inset);
    vec2 center=vec2(vStyle.w<64.?2.:vSize.x-2.,vSize.y-inset-high*.5);
    vec2 r=abs(vLocal-center)-vec2(0.,high*.5-1.);
    float mark=(1.-smoothstep(.7,1.3,length(max(r,0.))))*.55*abs(vStyle.z);
    pixel=mix(pixel,vec4(1.),mark);
  }
}`,
}

// Phase is periodic in both noise coordinates. The field flows upwards and
// curls sideways without uploading textures or computing pixels in JS.
export const lightShader = {
  vertex: vertex + `
flat out vec3 vLeft;
flat out vec3 vRight;
void main(){
  project(aRect.xy,aRect.zw,0.);
  if(uParams.y>.5) gl_Position.y=-gl_Position.y;
  vLeft=rgb(aStyle.x); vRight=rgb(aStyle.y);
}`,
  fragment: fragment + `
flat in vec3 vLeft;
flat in vec3 vRight;
uniform vec4 uParams;
float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p,float period){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  float a=mod(i.y,period), b=mod(i.y+1.,period);
  return mix(mix(hash(vec2(i.x,a)),hash(vec2(i.x+1.,a)),f.x),
             mix(hash(vec2(i.x,b)),hash(vec2(i.x+1.,b)),f.x),f.y);
}
void main(){
  float y=vSize.y-12.-vLocal.y;
  float h=max(0.,y)/max(1.,vSize.y-12.);
  float alpha=vStyle.z>0. ? vStyle.z*(.54*exp(-abs(y)*.35)+.14*exp(-abs(y)*.075)) : 0.;
  if(vStyle.w>.5 && y>0.) {
    float phase=uParams.x;
    vec2 p=vec2(vLocal.x*.032,h*3.-phase*12.);
    float curl=noise(p+vec2(0.,phase*6.),6.);
    p.x+=curl*1.6;
    float density=noise(p,12.)*.7+noise(p*2.4+vec2(curl,phase*4.8),24.)*.3;
    alpha+=smoothstep(.12,.92,density)*.34*(1.-h)*(1.-h);
  }
  vec3 tint=mix(vLeft,vRight,smoothstep(0.,1.,vLocal.x/vSize.x));
  pixel=vec4(tint,1.)*alpha*smoothstep(-12.,0.,y);
}`,
}

export const strikeShader = {
  vertex: vertex + `
in vec4 aMotion;
flat out vec3 vColor;
flat out float vAge;
void main(){
  float t=clamp((uView.z-aMotion.x)/aMotion.y,0.,1.);
  vec2 center=aRect.xy+aMotion.zw*t;
  if(aStyle.y==2.) center.y+=25.*t*t;
  float expand=aStyle.y==2.?1.-.55*t:1.+.45*t;
  vec2 size=aRect.zw*expand;
  project(center-.5*size,size,0.);
  vColor=rgb(aStyle.x);
  vAge=t;
}`,
  fragment: fragment + `
flat in vec3 vColor;
flat in float vAge;
uniform vec4 uParams;
void main(){
  vec2 p=vLocal/vSize*2.-1.;
  float r2=dot(p,p);
  if(r2>=1. || vAge>=1.) discard;
  float r=sqrt(r2), t=vAge, k=vStyle.y;
  float light;
  if(k==1.) light=exp(-65.*abs(r-.12-.72*t));
  else if(k==2.) light=1.-smoothstep(.35,.98,r);
  else if(k==5.) light=exp(-12.*abs(p.x))*max(0.,1.-abs(p.y));
  else {
    light=exp(-4.5*r2);
    if(k==3.) light*=.65+.3*sin(p.x*7.+p.y*5.+t*6.);
    else if(k==4.) light+=pow(abs(cos(5.*atan(p.y,p.x))),12.)*max(0.,1.-r);
  }
  float bloom=uParams.x*max(0.,light-uParams.y)*.32;
  float alpha=clamp((light+bloom)*vStyle.z*(1.-t)*(1.-smoothstep(.84,1.,r)),0.,1.);
  pixel=vec4(mix(vColor,vec3(1.),light*.23)*alpha,alpha);
}`,
}

export const keyShader = {
  vertex: vertex + `
flat out vec3 vColor;
void main(){
  project(aRect.xy,aRect.zw,0.);
  vColor=rgb(aStyle.x);
}`,
  fragment: fragment + `
flat in vec3 vColor;
void main(){
  vec2 uv=vLocal/vSize;
  float localX=uv.x*2.-1.;
  if(uv.y<vStyle.w && (localX<vStyle.y || localX>vStyle.z)) discard;
  float x=abs(localX);
  // Supply the soft rim previously painted again by the DOM keyboard.
  float edge=abs(x-.32);
  float light=.32*exp(-edge*9.)+.15*exp(-5.*x*x);
  light+=.13*max(0.,1.-edge*vSize.x*.09)+.055*max(0.,1.-x*2.);
  float fade=1.-smoothstep(.05,1.,uv.y);
  vec3 highlight=mix(vColor,vec3(1.),.48*exp(-10.*uv.y));
  pixel=vec4(highlight,1.)*light*fade;
}`,
}
