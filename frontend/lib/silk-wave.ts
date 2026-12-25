// The original cloth field, not translated decorative gradients. GPU and
// fallback share the same fold geometry and palette.
export type SilkPalette = { base: number[]; surface: number[]; accent: number[]; text: number[] };
export function silkSize(width:number,height:number,pixelRatio:number,mobile:boolean,fallback=false) {
  const maxPixels = fallback ? (mobile ? 130_000 : 310_000) : (mobile ? 320_000 : 1_500_000);
  const scale = Math.min(fallback ? .75 : Math.min(pixelRatio,1.5), Math.sqrt(maxPixels / Math.max(1,width*height)));
  return {width:Math.max(1,Math.floor(width*scale)),height:Math.max(1,Math.floor(height*scale))};
}
export function silkColor(u:number,v:number,t:number,palette:SilkPalette) {
  const a=u*5.5+v*3.2+1.35*Math.sin(v*4.8-u*1.9+t*.55)+.65*Math.sin(u*2.7+v*6.2-t*.4);
  const phase=a*2.3+t*.42+.45*Math.sin(a*1.7-v*4);
  const fold=Math.sin(phase);
  const ridge=Math.max(0,fold)**9;
  const shadow=(1+Math.sin(a*2.3+t*.42-.72))/2;
  const glow=.18+.24*Math.sin(u*3.1-v*1.9+t*.22)**2;
  const lum=glow+ridge*.43+shadow*.17;
  // Preserve the original dark, low-contrast cloth. Bring out the narrow
  // highlights a little, without creating large bright silver ribbons.
  return palette.base.map((b,c)=>b+(palette.surface[c]-b)*(.16+lum*.9)+(palette.accent[c]-b)*ridge*.038+(palette.text[c]-b)*(.012+.048*ridge+.012*shadow));
}
export const silkVertex = `
attribute vec2 position;
void main(){gl_Position=vec4(position,0.,1.);}
`;
export const silkFragment = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 resolution;
uniform float time;
uniform vec3 base;
uniform vec3 surface;
uniform vec3 accent;
uniform vec3 textColor;
void main(){
  vec2 uv=gl_FragCoord.xy/resolution;
  float u=uv.x, v=1.-uv.y, t=time;
  float a=u*5.5+v*3.2+1.35*sin(v*4.8-u*1.9+t*.55)+.65*sin(u*2.7+v*6.2-t*.4);
  float fold=sin(a*2.3+t*.42+.45*sin(a*1.7-v*4.));
  float ridge=pow(max(0.,fold),9.);
  float shadow=(1.+sin(a*2.3+t*.42-.72))/2.;
  float g=sin(u*3.1-v*1.9+t*.22);
  float glow=.18+.24*g*g;
  float lum=glow+ridge*.43+shadow*.17;
  vec3 color=base+(surface-base)*(.16+lum*.9)+(accent-base)*ridge*.038+(textColor-base)*(.012+.048*ridge+.012*shadow);
  // Very fine, stable dithering preserves dark tonal detail.
  float dither=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5;
  gl_FragColor=vec4(clamp(color+dither/255.,0.,1.),1.);
}
`;
