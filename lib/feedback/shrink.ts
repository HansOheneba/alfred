import { MAX_SCREENSHOT_BYTES } from "@/lib/feedback/send";

const LONG_EDGE = 1600;
const QUALITIES = [0.85, 0.7, 0.55];

/**
 * Redraws a picture as a JPEG no wider or taller than 1600 px, so three of them
 * fit in one request and the server only ever sees JPEGs. Null when the browser
 * can't open the picture (HEIC outside Safari, a file that isn't an image).
 */
export async function shrinkScreenshot(file: Blob): Promise<Blob | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  try {
    const scale = Math.min(1, LONG_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    // JPEG has no transparency: put see-through screenshots on white, not black.
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of QUALITIES) {
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
      if (blob && blob.size <= MAX_SCREENSHOT_BYTES) return blob;
    }
    return null;
  } finally {
    bitmap.close();
  }
}
