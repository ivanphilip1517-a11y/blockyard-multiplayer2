'use strict';
const express = require('express');
const path = require('path');
const app = express();
const PORT = process.env.PORT || 3000;

app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use(require('./blockyard-gemini-proxy'));

const gameFile = path.join(__dirname, 'Blockyard-Code-Studio-Gemini-Fixed.html');
app.get('/', (req, res) => res.sendFile(gameFile));
app.get('/health', (req, res) => res.json({ ok: true, service: 'blockyard' }));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Blockyard server listening on port ${PORT}`);
});
