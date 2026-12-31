// A listing's gallery: how many items it holds, what counts as a video, and
// how photos are added. Pure: shared by the editor, the AI connector and the
// guest photo library.
export const LISTING_GALLERY_MAX = 12

/** A video by its file type (the app uses the same test). */
export const isVideoUrl = (url: string) => {
  const path = url.split('?')[0]
  try { return /\.(mp4|mov|m4v|webm)$/i.test(decodeURIComponent(path)) } catch { return /\.(mp4|mov|m4v|webm)$/i.test(path) }
}

/** Added at the end, never twice, never the main photo again. What does not
 *  fit is left out and counted. */
export function addToGallery(gallery: string[], added: string[], img: string): { gallery: string[]; dropped: number } {
  const all = [...gallery, ...added.filter((u) => !gallery.includes(u) && u !== img)]
  return { gallery: all.slice(0, LISTING_GALLERY_MAX), dropped: Math.max(0, all.length - LISTING_GALLERY_MAX) }
}
