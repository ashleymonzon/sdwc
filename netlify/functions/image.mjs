import { getStore } from '@netlify/blobs';

// Serves event images saved by the admin: /api/image?k=<key>
export default async (req) => {
  const k = new URL(req.url).searchParams.get('k') || '';
  if (!/^[\w.-]+$/.test(k)) return new Response('Not found', { status: 404 });
  const res = await getStore('event-images').getWithMetadata(k, { type: 'arrayBuffer' });
  if (!res) return new Response('Not found', { status: 404 });
  return new Response(res.data, { headers: { 'content-type': res.metadata?.type || 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
};
