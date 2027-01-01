import { createRenderer, type Renderer, type SphereMessage } from './sphere-renderer';

let renderer: Renderer | undefined;
self.onmessage = ({ data }: MessageEvent<SphereMessage>) => {
  if (data.type === 'init') {
    const { canvas } = data;
    renderer = createRenderer(canvas);
    if (!renderer) return self.postMessage('unavailable');
    canvas.addEventListener('webglcontextlost', event => event.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => {
      renderer = createRenderer(canvas);
      self.postMessage('restored');
    });
  } else if (data.type === 'resize') {
    renderer?.resize(...data.args);
  } else {
    renderer?.draw(...data.args);
    self.postMessage('drawn');
  }
};
