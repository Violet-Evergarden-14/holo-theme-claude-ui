/** Image preparation for the composer.
 *
 * Photos and screenshots are often far larger than the model endpoint
 * accepts. Keep the original when it is already small, otherwise downscale
 * and re-encode to a compact JPEG/PNG before it ever reaches IPC or a
 * session file. This also keeps multi-megabyte images from making session
 * writes and chat renders feel heavy.
 */

const MAX_SOURCE_BYTES = 48 * 1024 * 1024
const MAX_IMAGE_BYTES = 4.2 * 1024 * 1024
const MAX_SIDE = 2048
const MIN_SIDE = 640

function base64Bytes(dataUrl) {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) return 0
  return Math.floor(((dataUrl.length - comma - 1) * 3) / 4)
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('图片解码失败'))
    image.src = dataUrl
  })
}

function encode(image, type, quality, side) {
  const scale = Math.min(1, side / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * scale))
  const height = Math.max(1, Math.round(image.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (type === 'image/jpeg') {
    // JPEG has no alpha; fill white so transparent screenshots don't turn
    // into black boxes.
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
  }
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, width, height)
  return canvas.toDataURL(type, quality)
}

/**
 * Turn a raw file or clipboard data URL into a model-friendly image.
 * Returns the original when it is already within the endpoint limits.
 */
export async function prepareImage(dataUrl, mediaType, name) {
  const originalBytes = base64Bytes(dataUrl)
  if (!dataUrl || !mediaType) return null

  // Animated GIFs lose their animation on a canvas; leave small ones alone.
  if (mediaType === 'image/gif' && originalBytes <= MAX_IMAGE_BYTES) {
    return { dataUrl, mediaType, name, size: originalBytes }
  }

  const image = await loadImage(dataUrl)
  const longest = Math.max(image.width, image.height)
  if (originalBytes <= MAX_IMAGE_BYTES && longest <= MAX_SIDE) {
    return { dataUrl, mediaType, name, size: originalBytes }
  }

  // PNG keeps text crisp; photos compress much better as JPEG. Try PNG first
  // for screenshots, then fall back to progressively smaller JPEGs.
  let type = mediaType === 'image/png' ? 'image/png' : 'image/jpeg'
  let quality = 0.92
  let side = Math.min(MAX_SIDE, longest)
  let output = encode(image, type, quality, side)

  while (base64Bytes(output) > MAX_IMAGE_BYTES && side > MIN_SIDE) {
    if (type === 'image/png') {
      type = 'image/jpeg'
      quality = 0.92
    } else if (quality > 0.74) {
      quality -= 0.06
    } else {
      side = Math.round(side * 0.82)
      quality = 0.9
    }
    output = encode(image, type, quality, side)
  }

  // If PNG never fit, the loop switched to JPEG; if the original was a
  // format the canvas cannot preserve, report the encoded type.
  const outType = output.slice(5, output.indexOf(';'))
  return {
    dataUrl: output,
    mediaType: outType,
    name,
    size: base64Bytes(output),
  }
}

export async function readImageFile(file) {
  if (!file || !file.type || !file.type.startsWith('image/')) return null
  if (file.size > MAX_SOURCE_BYTES) {
    throw new Error('单张图片不能超过 48 MB')
  }
  const dataUrl = await readAsDataUrl(file)
  return prepareImage(dataUrl, file.type, file.name || '图片')
}

export { MAX_SOURCE_BYTES }
