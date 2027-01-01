'use client';

import { useEffect, useRef } from 'react';
import { observeScrollActivity } from '@/lib/scroll-activity';

const plane = `#version 300 es
out vec2 uv;
void main(){
  uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(uv*2.-1.,0.,1.);
}`;

const foil = `#version 300 es
precision highp float;
uniform float time;
uniform vec3 tint;
in vec2 uv;
out vec4 color;

float hash(vec2 p) {
  vec3 v = fract(p.xyx * vec3(.1031,.11369,.13787));
  v += dot(v,v.yzx + 19.19);
  return fract((v.x + v.y)*v.z);
}
void main() {
  float t = time*.52;
  float grain = hash(gl_FragCoord.xy);
  float crease = uv.x * 5.2 - uv.y*1.6 + sin(uv.y*4.+t+uv.x*3.)*.63;
  float phase = crease + .78*sin(crease*1.26-t) + .8*t;
  float shine = pow(max(0.,cos(phase*3.)),5.);
  float glitter = step(.989,grain)*pow(max(0.,sin(15.*grain + t*8. + uv.x*7.)),12.);
  vec3 prism = .5+.5*cos(vec3(.4,2.4,4.7)+phase*2.);
  vec3 base = mix(prism,tint,.39);
  color = vec4(base + shine*.45 + grain*.14 + glitter,1.);
}`;

const wave = `#version 300 es
uniform float time, scale;
uniform vec2 pointer, size;
uniform int columns;
out float opacity;
void main() {
  float row = float(gl_VertexID / columns)/39.;
  float x = float(gl_VertexID % columns)/float(columns-1)-.5;
  float depth = .17 / (1.17-row);
  vec2 p = vec2(.5 + x*(1.07 + depth*1.15), .92-depth);
  float distanceToPointer = length((p-pointer)*vec2(size.x/size.y,1.));
  float swell = exp(-distanceToPointer*distanceToPointer*19.);
  float ridge = sin(17.*row + x*6. - time*1.05) + .48*cos(32.*x+row*8.+time*.69);
  p.y += .14*swell + depth*.112*ridge;
  gl_Position = vec4(p*2.-1.,0.,1.);
  gl_PointSize = scale*(1.35 + depth*2.35 + swell*2.);
  opacity = smoothstep(.08,.72,row)*(.19 + depth*.55 + swell*.24);
}`;

const dots = `#version 300 es
precision mediump float;
in float opacity;
uniform vec3 tint;
out vec4 color;
void main(){
  float a = opacity*(1.-smoothstep(.24,.5,length(gl_PointCoord-.5)));
  color = vec4(tint*a,a);
}`;

function makeEffect(canvas: HTMLCanvasElement, grid: boolean) {
  const gl = canvas.getContext('webgl2', { powerPreference: 'low-power', depth: false, antialias: false });
  if (!gl) return;
  const program = gl.createProgram();
  if (!program) return;
  for (const [type, source] of [[gl.VERTEX_SHADER, grid ? wave : plane], [gl.FRAGMENT_SHADER, grid ? dots : foil]] as const) {
    const shader = gl.createShader(type);
    if (!shader) {
      gl.deleteProgram(program);
      return;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return;
  }
  gl.useProgram(program);
  const uniform = (key: string) => gl.getUniformLocation(program, key);
  const time = uniform('time'), pointer = uniform('pointer');
  let columns = 0;
  return {
    resize(weak: boolean) {
      const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
      const limit = weak ? 160000 : grid ? 580000 : 210000;
      const ratio = Math.min(weak ? 1 : 1.65, devicePixelRatio, Math.sqrt(limit / (w*h)));
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      columns = Math.min(220, Math.ceil(w / (weak ? 11 : 8)));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uniform('size'), w, h);
      gl.uniform1i(uniform('columns'), columns);
      gl.uniform1f(uniform('scale'), ratio);
      const rgb = getComputedStyle(canvas).color.match(/\d+/g)?.map(Number);
      if (rgb) gl.uniform3f(uniform('tint'), rgb[0]/255, rgb[1]/255, rgb[2]/255);
    },
    draw(seconds: number, x: number, y: number) {
      gl.uniform1f(time, seconds);
      gl.uniform2f(pointer, x, y);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (grid) gl.drawArrays(gl.POINTS, 0, columns*40);
      else gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose: () => gl.deleteProgram(program),
  };
}

// Only the hero action and first featured plan request live foil.
function Effect({ grid = false }: { grid?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const container = canvas.parentElement!;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let gpu: ReturnType<typeof makeEffect>;
    let scrolling = false;
    let visible = false, dirty = true, weak = navigator.hardwareConcurrency <= 4;
    let frame = 0, last = 0, seconds = 0, dropped = 0;
    let x = -2, y = -2, targetX = -2, targetY = -2;
    function draw(now: number) {
      frame = 0;
      const dt = last ? now - last : 0;
      if (!last || dirty || dt >= (weak ? 80 : grid ? 40 : 55)) {
        dropped = dt > 75 ? dropped + 1 : Math.max(0, dropped - 1);
        if (!weak && dropped > 8) dirty = weak = true;
        gpu ??= makeEffect(canvas, grid);
        if (!gpu) {
          canvas.dataset.fallback = 'true';
          return;
        }
        if (dirty) gpu.resize(weak);
        dirty = false;
        last = now;
        seconds += Math.min(dt,100)/1000;
        x += (targetX-x)*.24;
        y += (targetY-y)*.24;
        gpu.draw(seconds,x,y);
      }
      if (!reduced.matches) frame = requestAnimationFrame(draw);
    }
    function schedule() {
      cancelAnimationFrame(frame);
      last = 0;
      if (visible && !document.hidden && (!scrolling || reduced.matches)) {
        frame = requestAnimationFrame(draw);
      }
    }
    function sync() {
      dirty = true;
      schedule();
    }
    const unsubscribe = observeScrollActivity(active => {
      scrolling = active;
      if (!reduced.matches) schedule();
    });
    function follow(event: PointerEvent) {
      if (!visible || reduced.matches) return;
      const box = canvas.getBoundingClientRect();
      targetX = (event.clientX-box.left)/box.width;
      targetY = 1-(event.clientY-box.top)/box.height;
      if (x < 0) x = targetX;
    }
    function leave() { targetY = -1; }
    function lost(event: Event) { event.preventDefault(); cancelAnimationFrame(frame); }
    function restore() { gpu = undefined; sync(); }
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; schedule(); });
    const theme = new MutationObserver(sync);
    const resize = new ResizeObserver(sync);
    observer.observe(canvas);
    resize.observe(canvas);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['style','data-theme'] });
    if (grid) {
      container.addEventListener('pointermove', follow, { passive:true });
      container.addEventListener('pointerleave', leave);
    }
    document.addEventListener('visibilitychange', schedule);
    reduced.addEventListener('change', sync);
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restore);
    return () => {
      unsubscribe();
      observer.disconnect();
      theme.disconnect();
      resize.disconnect();
      container.removeEventListener('pointermove', follow);
      container.removeEventListener('pointerleave', leave);
      document.removeEventListener('visibilitychange', schedule);
      reduced.removeEventListener('change', sync);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restore);
      cancelAnimationFrame(frame);
      gpu?.dispose();
    };
  }, [grid]);
  return <canvas aria-hidden="true" ref={ref} className={grid ? 'wave-grid' : 'foil'} />;
}

export function Foil({ live = true }: { live?: boolean }) {
  return live ? <Effect /> : <span aria-hidden="true" className="foil"><i /></span>;
}
export function WaveGrid() {
  return <Effect grid />;
}
