'use strict';
const express = require('express');
const router = express.Router();

const WINDOW_MS = 60_000;
const MAX_REQUESTS = 6;
const requestLog = new Map();

function rateLimited(req) {
  const now = Date.now();
  const key = String(req.ip || req.socket?.remoteAddress || 'unknown');
  const recent = (requestLog.get(key) || []).filter(t => now - t < WINDOW_MS);
  if (recent.length >= MAX_REQUESTS) {
    requestLog.set(key, recent);
    return true;
  }
  recent.push(now);
  requestLog.set(key, recent);
  return false;
}
function cleanText(value, max) {
  return typeof value === 'string' ? value.slice(0, max) : '';
}

router.post('/api/blockyard-ai-code', async (req, res) => {
  if (rateLimited(req)) return res.status(429).json({ error: 'Too many AI requests. Wait a minute and try again.' });
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return res.status(503).json({ error: 'Gemini is not configured. Add GEMINI_API_KEY in Render Environment Variables.' });
  const prompt = cleanText(req.body?.prompt, 1800).trim();
  const codeList = cleanText(req.body?.codeList, 24000);
  const apiReference = cleanText(req.body?.apiReference, 8000);
  if (!prompt) return res.status(400).json({ error: 'Describe what you want the AI to build.' });

  const model = String(process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const systemText = [
    'You are Blockyard AI Coder. Generate JavaScript for the Blockyard in-game coding sandbox.',
    'Return ONLY executable JavaScript source code. Do not use Markdown fences or explanations.',
    'Use only the provided Blockyard API. The available world methods are asynchronous; use await.',
    'Do not use fetch, network access, DOM, browser APIs, imports, eval, or external services.',
    'Keep builds compact, within the 32-block player radius, and within the world height.',
    'Use world.fill for bounded cuboids and keep each fill call at or below 900 blocks.',
    'The script runs in a restricted iframe and may only call the exposed Blockyard world/player/ui APIs.',
    '', 'BLOCKYARD BLOCKS, ITEMS, AND RECIPES:', codeList,
    '', 'BLOCKYARD JAVASCRIPT API:', apiReference,
    '', 'USER REQUEST:', prompt
  ].join('\\n');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: systemText }] }],
        generationConfig: { temperature: 0.25, maxOutputTokens: 6000 }
      }),
      signal: controller.signal
    });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const detail = payload?.error?.message || `Gemini API returned HTTP ${upstream.status}`;
      return res.status(upstream.status >= 500 ? 502 : upstream.status).json({ error: detail });
    }
    let code = (payload?.candidates?.[0]?.content?.parts || [])
      .map(part => typeof part.text === 'string' ? part.text : '').join('\\n').trim();
    code = code.replace(/^```(?:javascript|js)?\\s*/i, '').replace(/\\s*```\\s*$/, '').trim();
    if (!code) return res.status(502).json({ error: 'Gemini returned an empty response. Try a more specific build request.' });
    if (code.length > 16_000) code = code.slice(0, 16_000);
    return res.json({ code, model });
  } catch (error) {
    if (error?.name === 'AbortError') return res.status(504).json({ error: 'Gemini took too long to respond. Try again.' });
    return res.status(502).json({ error: 'Could not contact the Gemini API. Check the server network connection.' });
  } finally {
    clearTimeout(timeout);
  }
});
module.exports = router;
