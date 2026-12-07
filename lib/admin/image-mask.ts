import type { SupabaseClient } from "@supabase/supabase-js"
import sharp from "sharp"
import { CHAT_BUCKET, pinMedia } from "./media-lifecycle"
import type { DecodedImage } from "./story-images"
import type { Database } from "../supabase/database"

export const MASK_MAX_BYTES = 800_000
const MASK_MAX_PIXELS = 5_000_000

/** The browser paints into alpha. Store the binary mask as lossless WebP in chat-uploads. */
export async function encodeImageMask(file: Blob) {
  if (file.size === 0 || file.size > MASK_MAX_BYTES) return null
  const source = sharp(await file.arrayBuffer(), { limitInputPixels: MASK_MAX_PIXELS })
  const { format, hasAlpha, width, height } = await source.metadata()
  if (format !== "png" || !hasAlpha) return null
  const pixels = await source.extractChannel("alpha").raw().toBuffer()
  for (let i = 0; i < pixels.length; i++) {
    pixels[i] = pixels[i] >= 128 ? 255 : 0
  }
  if (!pixels.includes(255)) return null
  return sharp(pixels, { raw: { width, height, channels: 1 } })
    .webp({ lossless: true })
    .toBuffer()
}

export async function readImageMask(
  client: SupabaseClient<Database>,
  path: string,
  source: Uint8Array
) {
  await pinMedia(client, path)
  const { data, error } = await client.storage.from(CHAT_BUCKET).download(path)
  if (error || !data || data.size > MASK_MAX_BYTES) throw new Error("Mask unavailable")

  const mask = sharp(await data.arrayBuffer(), { limitInputPixels: MASK_MAX_PIXELS })
  const { width, height, format } = await mask.metadata()
  const { autoOrient } = await sharp(source).metadata()
  if (format !== "webp" || width !== autoOrient.width || height !== autoOrient.height)
    throw new Error("Mask dimensions do not match the source image")
  const pixels = await mask.extractChannel(0).raw().toBuffer()
  if (!pixels.includes(255) || pixels.some((value) => value !== 0 && value !== 255))
    throw new Error("Invalid mask pixels")

  const raw = { width, height, channels: 1 } as const
  const png = await sharp(pixels, { raw }).toColourspace("b-w").png().toBuffer()
  return {
    dataUrl: `data:image/png;base64,${png.toString("base64")}`,
    async apply(edited: DecodedImage) {
      // OpenRouter returns resolution tiers. Restore the exact source canvas
      // and composite against it before either workflow encodes its JPEG.
      if (Math.abs((edited.width / edited.height) / (width / height) - 1) > 0.02)
        throw new Error("Edited image has the wrong shape for the mask")
      const rgb = await sharp(edited.bytes)
        .autoOrient()
        .resize(width, height, { fit: "fill" })
        .toColourspace("srgb")
        .removeAlpha()
        .raw()
        .toBuffer()
      const overlay = await sharp(rgb, { raw: { width, height, channels: 3 } })
        .joinChannel(pixels, { raw })
        .raw()
        .toBuffer()
      return sharp(source)
        .autoOrient()
        .toColourspace("srgb")
        .composite([{ input: overlay, raw: { width, height, channels: 4 } }])
        .png()
        .toBuffer()
    },
  }
}
