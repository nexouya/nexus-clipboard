// Playwright-only expression. Decode the actual Chromium screenshot including
// alpha; CSS inspection by itself cannot expose an unpainted corner.
async ({ pixels, guard, depth }) => {
  const bytes = Uint8Array.from(atob(pixels), c => c.charCodeAt(0));
  const bitmap = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
  const { width, height } = bitmap;
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const data = ctx.getImageData(0, 0, width, height).data;
  const edges = {};
  for (const side of ["left", "top", "right", "bottom"]) {
    const length = ["left", "right"].includes(side) ? height : width;
    let nonOpaque = 0, bandPixels = 0, longest = 0;
    for (let d = 0; d < depth; d++) {
      let white = 0;
      for (let p = 0; p < length; p++) {
        const x = side === "left" ? d : side === "right" ? width - d - 1 : p;
        const y = side === "top" ? d : side === "bottom" ? height - d - 1 : p;
        const offset = 4 * (y * width + x);
        if (data[offset + 3] !== 255) nonOpaque++;
        if (p >= guard && p < length - guard &&
            Math.min(data[offset], data[offset + 1], data[offset + 2]) >= 254) white++;
      }
      bandPixels = white >= 0.90 * (length - 2 * guard) ? bandPixels + 1 : 0;
      longest = Math.max(longest, bandPixels);
    }
    edges[side] = { nonOpaque, longestWhiteBand: longest };
  }
  return { width, height, edges };
}
