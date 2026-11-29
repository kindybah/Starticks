import { randomUUID } from 'node:crypto';
import { S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { ALLOWED_IMAGE_TYPES, MAX_UPLOAD_BYTES, type Media, type UploadTarget } from './store/types';

/** Browser uploads straight to S3 with a short-lived presigned POST; the API never proxies image bytes. */
export class S3Media implements Media {
  private s3 = new S3Client({});
  constructor(private bucket: string, private publicBase: string) {}

  async createUpload(contentType: string): Promise<UploadTarget> {
    const ext = ALLOWED_IMAGE_TYPES[contentType]!;
    const key = `media/${randomUUID()}.${ext}`;
    const { url, fields } = await createPresignedPost(this.s3, {
      Bucket: this.bucket,
      Key: key,
      Conditions: [
        ['content-length-range', 1, MAX_UPLOAD_BYTES],
        ['eq', '$Content-Type', contentType],
      ],
      Fields: { 'Content-Type': contentType },
      Expires: 300,
    });
    // Empty publicBase → site-relative path; both CloudFront sites serve /media/* from this bucket.
    return { url, fields, publicUrl: `${this.publicBase.replace(/\/$/, '')}/${key}` };
  }
}

/** Dev-only: keeps uploads in memory and serves them from the local API. */
export class MemoryMedia implements Media {
  files = new Map<string, { type: string; body: Uint8Array }>();
  constructor(private publicBase: string) {}

  async createUpload(contentType: string): Promise<UploadTarget> {
    const key = `${randomUUID()}.${ALLOWED_IMAGE_TYPES[contentType]}`;
    return {
      url: `/api/dev-uploads/${key}`,
      fields: { 'Content-Type': contentType },
      publicUrl: `${this.publicBase}/api/dev-uploads/${key}`,
    };
  }
}
