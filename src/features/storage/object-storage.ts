import { DeleteObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { inject, injectable } from 'tsyringe'
import { TOKENS } from '../../container.js'
import { AppError } from '../../utilities/app-error.js'
import type { AppConfig } from '../../utilities/config.js'

export interface ObjectStorage {
  readonly configured: boolean
  put(key: string, body: Buffer, contentType: string): Promise<string>
  delete(key: string): Promise<void>
  keyFromUrl(url: string): string | null
}

@injectable()
export class S3Storage implements ObjectStorage {
  private client: S3Client | undefined

  constructor(@inject(TOKENS.Config) private readonly config: AppConfig) {}

  get configured() {
    return this.config.storageConfigured
  }

  async put(key: string, body: Buffer, contentType: string) {
    const { bucket, publicUrl } = this.settings()
    try {
      await this.s3().send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: 'public, max-age=31536000, immutable',
        }),
      )
    } catch (error) {
      console.error(`[storage] upload of ${key} failed`, error)
      throw new AppError(502, 'STORAGE_ERROR', 'Could not store the photo. Try again.')
    }
    return `${publicUrl}/${key}`
  }

  async delete(key: string) {
    await this.s3().send(new DeleteObjectCommand({ Bucket: this.settings().bucket, Key: key }))
  }

  keyFromUrl(url: string) {
    const base = this.config.s3PublicUrl
    if (!base || !url.startsWith(`${base}/`)) return null
    return url.slice(base.length + 1)
  }

  private s3() {
    if (!this.client) {
      const { accessKeyId, secretAccessKey } = this.settings()
      this.client = new S3Client({
        region: this.config.s3Region,
        endpoint: this.config.s3Endpoint,
        forcePathStyle: Boolean(this.config.s3Endpoint),
        credentials: { accessKeyId, secretAccessKey },
      })
    }
    return this.client
  }

  private settings() {
    const { s3Bucket, s3AccessKeyId, s3SecretAccessKey, s3PublicUrl } = this.config
    if (!s3Bucket || !s3AccessKeyId || !s3SecretAccessKey || !s3PublicUrl) {
      throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'Photo uploads are not set up yet')
    }
    return { bucket: s3Bucket, accessKeyId: s3AccessKeyId, secretAccessKey: s3SecretAccessKey, publicUrl: s3PublicUrl }
  }
}
