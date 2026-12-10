'use client'
/** Make a photo small enough to send through an API route (the platform caps
 *  a request near 4.5 MB). A file already under the limit goes as it is, so a
 *  transparent PNG logo keeps its transparency; a larger one is redrawn at
 *  most `max` pixels on its long side. */
export async function shrinkImage(file: File, { max = 1920, keepAlpha = false } = {}): Promise<Blob> {
  const ok = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
  if (ok && file.size <= 3.5 * 1024 * 1024) return file
  try {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((r) => (keepAlpha ? canvas.toBlob(r, 'image/png') : canvas.toBlob(r, 'image/jpeg', 0.84)))
    return blob ?? file
  } catch { return file }
}
