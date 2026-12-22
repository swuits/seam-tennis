import { handleShareVideo } from './_lib/core';
import { shareDeps } from './_lib/deps';

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'private, max-age=300' } });

/** GET /api/share-video?token=… — short-lived signed URLs for a shared match's video. */
export async function GET(request: Request): Promise<Response> {
  try {
    const token = new URL(request.url).searchParams.get('token');
    const result = await handleShareVideo(token, shareDeps());
    return json(result.status, result.body);
  } catch (e) {
    console.error('share-video failed', e);
    return json(500, { error: 'Could not load the video.' });
  }
}
