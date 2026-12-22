/**
 * Checks that the dots are drawn exactly where the map is, on every frame. Red squares are drawn in
 * the map itself, where Google says that each place is, so they should always be under the dots.
 */

import type { Page } from "@playwright/test";
import type { Place } from "../data/places.js";

export async function showSquaresUnderDots(page: Page, places: readonly Place[]): Promise<void> {
  await page.evaluate((places) => {
    const overlay = new google.maps.WebGLOverlayView();
    overlay.onAdd = () => undefined;
    overlay.onRemove = () => undefined;
    overlay.onContextLost = () => undefined;
    overlay.onContextRestored = () => undefined;
    overlay.onDraw = ({ gl, transformer }) => {
      const { drawingBufferWidth: width, drawingBufferHeight: height } = gl;
      const half = Math.round(3 * window.devicePixelRatio);
      // Google expects to find its settings as it left them
      const isScissorOn = gl.isEnabled(gl.SCISSOR_TEST);
      const box: Iterable<number> = gl.getParameter(gl.SCISSOR_BOX);
      const color: Iterable<number> = gl.getParameter(gl.COLOR_CLEAR_VALUE);
      const mask: Iterable<boolean> = gl.getParameter(gl.COLOR_WRITEMASK);
      const [left = 0, bottom = 0, boxWidth = 0, boxHeight = 0] = box;
      const [red = 0, green = 0, blue = 0, alpha = 0] = color;
      const [hasRed = true, hasGreen = true, hasBlue = true, hasAlpha = true] = mask;

      gl.enable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.clearColor(1, 0, 0, 1);
      for (const { lat, lng } of places) {
        const matrix = transformer.fromLatLngAltitude({ lat, lng, altitude: 0 });
        const w = matrix[15] ?? 1;
        const x = ((matrix[12] ?? 0) / w / 2 + 0.5) * width;
        const y = ((matrix[13] ?? 0) / w / 2 + 0.5) * height;
        if (x > half && y > half && x < width - half && y < height - half) {
          gl.scissor(Math.round(x - half), Math.round(y - half), 2 * half, 2 * half);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
      }
      if (!isScissorOn) {
        gl.disable(gl.SCISSOR_TEST);
      }
      gl.scissor(left, bottom, boxWidth, boxHeight);
      gl.clearColor(red, green, blue, alpha);
      gl.colorMask(hasRed, hasGreen, hasBlue, hasAlpha);
    };
    overlay.setMap(window.testMap ?? null);
  }, places);
  await page.waitForTimeout(1000);
}

/**
 * Pinches the map in and out quickly while recording it.
 * @param slowdown - How many times slower to make the processor
 * @returns How many frames were recorded, and how many red pixels the worst one has
 */
export async function watchForRed(
  page: Page,
  slowdown: number
): Promise<{ readonly frames: number; readonly red: number }> {
  const session = await page.context().newCDPSession(page);
  const frames: string[] = [];
  session.on("Page.screencastFrame", ({ data, sessionId }) => {
    frames.push(data);
    // The last frame can arrive after the recording, when there's nothing left to confirm it to
    session.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined);
  });
  await session.send("Emulation.setCPUThrottlingRate", { rate: slowdown });
  await session.send("Page.startScreencast", { format: "png" });
  const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
  for (const scaleFactor of [4, 0.25]) {
    await session.send("Input.synthesizePinchGesture", {
      x: width / 2,
      y: height * 0.55,
      scaleFactor,
      relativeSpeed: 1200,
      gestureSourceType: "touch",
    });
  }
  await session.send("Page.stopScreencast");
  await session.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await session.detach();

  // Counted in another page, so that it doesn't slow down this one
  const reader = await page.context().newPage();
  const counts = await reader.evaluate(
    (frames) =>
      Promise.all(
        frames.map(async (data) => {
          const image = new Image();
          image.src = `data:image/png;base64,${data}`;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext("2d");
          context?.drawImage(image, 0, 0);
          const pixels = context?.getImageData(0, 0, canvas.width, canvas.height).data ?? [];
          let count = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            const [red = 0, green = 0, blue = 0] = [pixels[i], pixels[i + 1], pixels[i + 2]];
            if (red > 200 && green < 90 && blue < 90) {
              count++;
            }
          }
          return count;
        })
      ),
    frames
  );
  await reader.close();
  return { frames: frames.length, red: Math.max(0, ...counts) };
}
