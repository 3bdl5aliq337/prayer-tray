// 3D depth motion for the scene picture: the picture plus its depth map (white = near) are drawn with WebGL,
// and a slow "camera" drift moves near things more than far things. If anything fails, the flat picture stays.
window.depthScene = function depthScene(holder, imageUrl, depthUrl, onReady) {
  const load = (url) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
  return Promise.all([load(imageUrl), load(depthUrl)]).then(([img, dep]) => {
    const cv = document.createElement('canvas');
    cv.className = 'depth';
    const gl = cv.getContext('webgl', { antialias: false, alpha: false, powerPreference: 'low-power' });
    if (!gl) throw new Error('no webgl');
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 v; void main(){ v = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }'));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `precision mediump float;
      varying vec2 v; uniform sampler2D img, dep; uniform vec2 cam, fit; uniform float zoom, push;
      void main(){
        vec2 uv = (vec2(v.x, 1. - v.y) - .5) * fit / zoom + .5;      // cover the card, a little zoomed for margin
        float d = texture2D(dep, uv).r;                               // first guess of the depth here
        vec2 c = uv - .5;                                             // near things also grow as the camera moves in (dolly)
        d = texture2D(dep, uv - cam * (d - .5) - c * push * d).r;     // second look: steadier edges
        gl_FragColor = texture2D(img, uv - cam * (d - .5) - c * push * d);
      }`));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const tex = (unit, image) => {
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    };
    tex(0, img); tex(1, dep);
    gl.uniform1i(gl.getUniformLocation(prog, 'img'), 0); gl.uniform1i(gl.getUniformLocation(prog, 'dep'), 1);
    const uCam = gl.getUniformLocation(prog, 'cam'), uFit = gl.getUniformLocation(prog, 'fit'), uZoom = gl.getUniformLocation(prog, 'zoom'), uPush = gl.getUniformLocation(prog, 'push');

    holder.prepend(cv);
    const size = () => {
      const w = holder.clientWidth, h = holder.clientHeight, r = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.max(2, Math.round(w * r)); cv.height = Math.max(2, Math.round(h * r));
      gl.viewport(0, 0, cv.width, cv.height);
      const box = w / h, pic = img.width / img.height;           // "cover": crop the longer side
      gl.uniform2f(uFit, box > pic ? 1 : box / pic, box > pic ? pic / box : 1);
    };
    size(); new ResizeObserver(size).observe(holder);

    const AMP = 0.10, t0 = performance.now();                    // how far the nearest things travel, as a share of the width
    let live = true;
    const frame = (now) => {
      if (!live) return;
      const t = (now - t0) / 1000;
      // a slow sideways sway with a little rise and fall, and a very slow push in
      gl.uniform2f(uCam, Math.sin(t * 0.42) * AMP, Math.sin(t * 0.27 + 1.1) * AMP * 0.45); // one sway in about 15 s, so it shows within a card's time
      const k = (1 - Math.cos(Math.min(t, 30) / 30 * Math.PI)) / 2;   // 0 to 1 over half a minute, eased
      gl.uniform1f(uZoom, 1.16 + 0.04 * k);                          // enough margin that the stronger motion never shows the picture's edge
      gl.uniform1f(uPush, 0.17 * k);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    requestAnimationFrame(() => { cv.classList.add('ok'); if (onReady) onReady(); });
    return () => { live = false; };
  });
};
