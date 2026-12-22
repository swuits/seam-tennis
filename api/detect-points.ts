import { handleDetect } from './_lib/core';
import { detectDeps } from './_lib/deps';

export const config = { maxDuration: 300 };

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** POST /api/detect-points — find points in a user's uploaded match video. */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'Invalid JSON.' });
  }
  try {
    const result = await handleDetect(request.headers.get('authorization'), body, detectDeps);
    return json(result.status, result.body);
  } catch (e) {
    console.error('detect-points failed', e);
    return json(500, { error: 'Point detection failed on the server.' });
  }
}
