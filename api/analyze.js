export const config = { runtime: 'edge' };

// Abort the upstream Anthropic call if it exceeds this deadline, so a stalled
// connection returns 504 instead of hanging until the platform kills the function.
const UPSTREAM_TIMEOUT_MS = 30000;

const JSON_HEADERS = { 'Content-Type': 'application/json' };

function json(data, status) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}

export default async function handler(req) {
  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  // Malformed or empty JSON is a client error (400), not an unhandled crash.
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid JSON body' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json({ error: 'Request body must be a JSON object' }, 400);
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const data = await res.json();
    return json(data, res.status);
  } catch (err) {
    if (err?.name === 'AbortError') {
      return json({ error: 'Upstream request timed out' }, 504);
    }
    return json({ error: 'Upstream request failed' }, 502);
  } finally {
    clearTimeout(timeout);
  }
}
