import { randomUUID } from 'node:crypto';
import { GetObjectCommand, HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ALLOWED_DOC_TYPES, MAX_DOC_BYTES } from '@starticks/shared';
import { ALLOWED_IMAGE_TYPES, MAX_UPLOAD_BYTES, type Media, type UploadTarget } from './store/types';

const docKey = (organizerId: string, contentType: string) => `verification/${organizerId}/${randomUUID()}.${ALLOWED_DOC_TYPES[contentType]}`;

/** Browser uploads straight to S3 with a short-lived presigned POST; the API never proxies image bytes. */
export class S3Media implements Media {
  private s3 = new S3Client({});
  /** `docsBucket` is a separate private bucket for organizer verification documents (never served by CloudFront). */
  constructor(private bucket: string, private publicBase: string, private docsBucket?: string) {}

  private docs() {
    if (!this.docsBucket) throw new Error('DOCS_BUCKET not configured');
    return this.docsBucket;
  }
  async createDocUpload(organizerId: string, contentType: string) {
    const key = docKey(organizerId, contentType);
    const { url, fields } = await createPresignedPost(this.s3, {
      Bucket: this.docs(),
      Key: key,
      Conditions: [
        ['content-length-range', 1, MAX_DOC_BYTES],
        ['eq', '$Content-Type', contentType],
      ],
      Fields: { 'Content-Type': contentType },
      Expires: 300,
    });
    return { url, fields, publicUrl: '', key };
  }
  async docExists(key: string) {
    try {
      await this.s3.send(new HeadObjectCommand({ Bucket: this.docs(), Key: key }));
      return true;
    } catch {
      return false;
    }
  }
  async docUrl(key: string, filename: string) {
    const safe = filename.replace(/[^\w.\- ]+/g, '_').slice(0, 120);
    return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.docs(), Key: key, ResponseContentDisposition: `inline; filename="${safe}"` }), { expiresIn: 300 });
  }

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
  /** `strictDocs` (local dev) requires documents to be uploaded before submission; tests skip the upload step. */
  constructor(private publicBase: string, private opts: { strictDocs?: boolean } = {}) {}

  async createDocUpload(organizerId: string, contentType: string) {
    const key = docKey(organizerId, contentType);
    const file = key.split('/').pop()!;
    return { url: `/api/dev-docs/${organizerId}/${file}`, fields: { 'Content-Type': contentType }, publicUrl: '', key };
  }
  async docExists(key: string) {
    return this.files.has(key) || !this.opts.strictDocs;
  }
  async docUrl(key: string) {
    const [, org, file] = key.split('/');
    return `${this.publicBase}/api/dev-docs/${org}/${file}`;
  }

  async createUpload(contentType: string): Promise<UploadTarget> {
    const key = `${randomUUID()}.${ALLOWED_IMAGE_TYPES[contentType]}`;
    return {
      url: `/api/dev-uploads/${key}`,
      fields: { 'Content-Type': contentType },
      publicUrl: `${this.publicBase}/api/dev-uploads/${key}`,
    };
  }
}
