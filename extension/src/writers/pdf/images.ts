// Cover images for the PDF, which can embed JPEG files as they are.
import { ownBytes } from "../../utils/bytes";

export interface JpegInfo {
  width: number;
  height: number;
  components: number;
}

/** Size and color components of a JPEG, or null if it is not one. */
export function jpegSize(bytes: Uint8Array): JpegInfo | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1];
    const length = (bytes[i + 2] << 8) | bytes[i + 3];
    // Start-of-frame markers (not DHT, JPG or DAC)
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return {
        height: (bytes[i + 5] << 8) | bytes[i + 6],
        width: (bytes[i + 7] << 8) | bytes[i + 8],
        components: bytes[i + 9],
      };
    }
    i += 2 + length;
  }
  return null;
}

/** The image as JPEG, converting it if needed; null if it cannot be read. */
export async function toJpeg(bytes: Uint8Array | null): Promise<Uint8Array | null> {
  if (!bytes) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return bytes;
  try {
    const image = await createImageBitmap(new Blob([bytes as BlobPart]));
    const canvas = new OffscreenCanvas(image.width, image.height);
    canvas.getContext("2d")!.drawImage(image, 0, 0);
    const jpeg = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.9 });
    return ownBytes(await jpeg.arrayBuffer());
  } catch {
    return null; // no cover page rather than no book
  }
}
