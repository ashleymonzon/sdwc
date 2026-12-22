import { getStore } from '@netlify/blobs';

// Serves event images saved by the admin upload: /api/image?k=<key>
export default async (req) => {
  const k = new URL(req.url).searchParams.get('k') || '';
  if (!/^[\w.-]+$/.test(k)) return new Response('Not found', { status: 404 });
  const blob = await getStore('event-images').get(k, { type: 'arrayBuffer' });
  if (!blob) return new Response('Not found', { status: 404 });
  return new Response(blob, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
};
