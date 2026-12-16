import { createHmac, timingSafeEqual } from 'node:crypto';

/** Verifies the X-Hub-Signature-256 header of a GitHub webhook payload. */
export function verifyWebhookSignature(
  payload: string | Buffer,
  signature: string | undefined,
  secret: string,
): boolean {
  if (!signature || !signature.startsWith('sha256=')) return false;
  const expected =
    'sha256=' + createHmac('sha256', secret).update(payload).digest('hex');

  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
