// Vercel serverless function: exposes only the Supabase Project URL and Publishable key.
// These are public client credentials. NEVER return SUPABASE_SECRET_KEY or service_role here.
module.exports = function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const url = process.env.SUPABASE_URL;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    return res.status(503).json({
      error: 'Supabase is not configured',
      missing: [
        !url ? 'SUPABASE_URL' : null,
        !publishableKey ? 'SUPABASE_PUBLISHABLE_KEY' : null
      ].filter(Boolean)
    });
  }

  if (!/^https:\/\//i.test(url)) {
    return res.status(500).json({ error: 'SUPABASE_URL must be a valid HTTPS project URL' });
  }

  return res.status(200).json({ url: url, publishableKey: publishableKey });
};
