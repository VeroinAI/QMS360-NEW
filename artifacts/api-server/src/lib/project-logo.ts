import sharp from "sharp";
import { HttpError } from "./workspace";

const MAX_BYTES = 1024 * 1024;

/** Validate the upload and store a compact PNG, keeping the whole image and its proportions. */
export async function normaliseProjectLogo(value: string): Promise<string> {
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new HttpError(422, "Logo must be a PNG, JPEG or WebP image");
  const bytes = Buffer.from(match[1]!, "base64");
  if (bytes.length > MAX_BYTES) throw new HttpError(422, "Logo must be 1 MB or smaller");
  try {
    const output = await sharp(bytes, { limitInputPixels: 16_000_000 }).rotate()
      .resize({ width: 600, height: 240, fit: "inside", withoutEnlargement: true })
      .png({ compressionLevel: 9 }).toBuffer();
    return `data:image/png;base64,${output.toString("base64")}`;
  } catch {
    throw new HttpError(422, "Logo must be a valid PNG, JPEG or WebP image");
  }
}
