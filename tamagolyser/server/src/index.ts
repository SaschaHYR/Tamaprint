import express from 'express';
import cors from 'cors';
import { verifyToken } from './auth.js';
import { awardToken, getTokenCount } from './store.js';

const PORT = process.env['PORT'] ? parseInt(process.env['PORT']) : 3001;

// SprintRay origins that may call this server
const ALLOWED_ORIGINS = [
  'https://d15k7yvtcznbwq.cloudfront.net',   // production SprintRay
  'https://d1eyjvlkhhrfrs.cloudfront.net',   // portal emulator
  'http://localhost:4231',                    // local emulator
  'http://localhost:4220',                    // local dev (vite)
];

const app = express();
app.use(cors({ origin: ALLOWED_ORIGINS, credentials: false }));
app.use(express.json());

/** POST /token — award a token for a unique file hash.
 *  Body: { hash: string }
 *  Authorization: Bearer <SprintRay JWT>
 */
app.post('/token', async (req, res) => {
  try {
    const claims = await verifyToken(req.headers['authorization']);
    const hash = typeof req.body?.hash === 'string' ? req.body.hash : null;
    if (!hash || !/^[0-9a-f]{64}$/.test(hash)) {
      res.status(400).json({ error: 'Invalid hash. Expected SHA-256 hex string.' });
      return;
    }
    const { count, wasNew } = awardToken(claims.sub, hash);
    res.json({ count, wasNew });
  } catch (e) {
    res.status(401).json({ error: (e instanceof Error ? e.message : String(e)) });
  }
});

/** GET /tokens — get token count for the authenticated user. */
app.get('/tokens', async (req, res) => {
  try {
    const claims = await verifyToken(req.headers['authorization']);
    const count = getTokenCount(claims.sub);
    res.json({ count });
  } catch (e) {
    res.status(401).json({ error: (e instanceof Error ? e.message : String(e)) });
  }
});

app.listen(PORT, () => {
  console.log(`Tamagolyser token server listening on http://localhost:${PORT}`);
});
