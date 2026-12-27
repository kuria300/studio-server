import { injectable } from 'tsyringe'
import { AppError } from '../../utilities/app-error.js'

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
export const IMAGE_CONTENT_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

export interface InspectedImage {
  contentType: (typeof IMAGE_CONTENT_TYPES)[number]
  extension: 'jpg' | 'png' | 'webp'
}

/**
 * Decides what an uploaded file is from its first bytes, never from the Content-Type header or a
 * file name, which the client controls.
 */
@injectable()
export class ImageInspector {
  inspect(body: unknown): InspectedImage {
    if (!Buffer.isBuffer(body) || body.length === 0) {
      throw new AppError(415, 'UNSUPPORTED_IMAGE', 'Send the photo as a JPEG, PNG or WebP file')
    }
    if (body.length >= 3 && body[0] === 0xff && body[1] === 0xd8 && body[2] === 0xff) {
      return { contentType: 'image/jpeg', extension: 'jpg' }
    }
    if (body.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
      return { contentType: 'image/png', extension: 'png' }
    }
    if (body.subarray(0, 4).toString('latin1') === 'RIFF' && body.subarray(8, 12).toString('latin1') === 'WEBP') {
      return { contentType: 'image/webp', extension: 'webp' }
    }
    throw new AppError(415, 'UNSUPPORTED_IMAGE', 'The file is not a JPEG, PNG or WebP image')
  }
}
