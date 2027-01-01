// Project a latitude/longitude mesh onto the upper part of a sphere.
// The CSS horizon and shader share a radius and an origin.
const vertex = `#version 300 es
uniform vec2 size, angles;
uniform float radius, pixelRatio;
uniform int columns;
uniform vec3 ripple;
out float brightness;
out float flash;
void main() {
  float stepAngle = 6.2831853 / float(columns);
  float lat = float(gl_VertexID / columns) * stepAngle - 1.5707963;
  // Shorter parallels need fewer points to keep the poles from turning into lines.
  float count = max(1., round(float(columns) * cos(lat)));
  float index = float(gl_VertexID % columns);
  gl_Position = vec4(0.,0.,2.,1.);
  if (index >= count) return;
  float lon = index * 6.2831853 / count + angles.x;
  vec3 p = vec3(cos(lat)*sin(lon), sin(lat), cos(lat)*cos(lon));
  float c = cos(angles.y), s = sin(angles.y);
  p.yz = mat2(c,s,-s,c) * p.yz;
  p.xy = mat2(.96,.28,-.28,.96) * p.xy;
  vec2 pos = vec2(size.x*.5, size.y*.26 + radius) + radius*vec2(p.x,-p.y);
  if (p.z < 0. || pos.y > size.y + 6. || abs(pos.x - size.x*.5) > size.x*.5 + 6.) return;
  gl_Position = vec4(pos/size * vec2(2.,-2.) + vec2(-1.,1.), 0., 1.);
  float light = clamp(.58 - .56*p.x + .18*p.z, .16, 1.);
  float d = (length(pos-ripple.xy) - ripple.z) / (radius*.064);
  flash = exp(-d*d) * (1.-smoothstep(.65,1.65,ripple.z/radius));
  brightness = (.16+.48*light) * smoothstep(.015,.38,p.z) * smoothstep(.03,.34,cos(lat));
  gl_PointSize = (1.75 + 1.3*light + flash*2.7) * pixelRatio;
}`;

const fragment = `#version 300 es
precision mediump float;
in float brightness;
in float flash;
uniform vec3 tint;
out vec4 color;
void main() {
  float dotAlpha = 1.-smoothstep(.22,.50,length(gl_PointCoord-.5));
  float alpha = dotAlpha*min(1.,brightness+flash);
  color = vec4(mix(tint, vec3(1.), flash)*alpha, alpha);
}`;

export function createRenderer(canvas: HTMLCanvasElement | OffscreenCanvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, powerPreference: 'low-power' }) as WebGL2RenderingContext | null;
  if (!gl) return;
  const program = gl.createProgram();
  if (!program) return;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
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
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const angles = uniform('angles'), ripple = uniform('ripple');
  let first = 0, points = 0;
  return {
    resize(width: number, height: number, radius: number, low: boolean, dpr: number, rgb: number[]) {
      const ratio = Math.min(dpr, low ? 1 : 2, Math.sqrt((low ? 420000 : 1050000) / (width * height)));
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      gl.viewport(0, 0, canvas.width, canvas.height);
      const columns = 4 * Math.round(Math.min(low ? 70 : 112, radius / (low ? 9 : 7)));
      // Skip entire parallels below the canvas, allowing for both rotations and the point radius.
      const bottom = Math.asin(Math.max(-1, 1 - (.74 * height + 6) / radius));
      const firstRow = Math.max(0, Math.floor((bottom - .62 + Math.PI / 2) * columns / (2 * Math.PI)));
      first = firstRow * columns;
      points = columns * (columns / 2 + 1) - first;
      gl.uniform2f(uniform('size'), width, height);
      gl.uniform1f(uniform('pixelRatio'), ratio * (width < 600 ? .8 : 1));
      gl.uniform1f(uniform('radius'), radius);
      gl.uniform1i(uniform('columns'), columns);
      gl.uniform3f(uniform('tint'), rgb[0] / 255, rgb[1] / 255, rgb[2] / 255);
    },
    draw(yaw: number, pitch: number, x: number, y: number, distance: number) {
      gl.uniform2f(angles, yaw, pitch);
      gl.uniform3f(ripple, x, y, distance);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.POINTS, first, points);
    },
    dispose: () => gl.deleteProgram(program),
  };
}

export type Renderer = NonNullable<ReturnType<typeof createRenderer>>;
export type SphereMessage =
  | { type: 'init'; canvas: OffscreenCanvas }
  | { type: 'resize'; args: Parameters<Renderer['resize']> }
  | { type: 'draw'; args: Parameters<Renderer['draw']> };
