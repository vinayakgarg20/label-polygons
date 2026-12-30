// Development only: `frameCost()` in the console times redraws, `longTasks` lists page freezes.
window.longTasks = [];
new PerformanceObserver((list) => {
  for (const { startTime, duration } of list.getEntries()) window.longTasks.push([startTime, duration].map(Math.round));
}).observe({ entryTypes: ["longtask"] });

window.frameCost = (runs = 15) => {
  const { deck } = window.layers[0].context;
  const gl = document.querySelector("canvas").getContext("webgl2");
  const times = [];
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now();
    deck.redraw("frame cost");
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); // waits for the GPU
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return { medianMs: times[runs >> 1], maxMs: times[runs - 1] };
};
