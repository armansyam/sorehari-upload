require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');
const { handleTus } = require('./routes/upload');
const sessionsRouter = require('./routes/sessions');

const app = express();
const PORT = process.env.PORT || 3001;

// Security
app.use(helmet({
  contentSecurityPolicy: false, // allow inline scripts in HTML
  crossOriginEmbedderPolicy: false,
}));

// CORS — allow main sorehari.my.id + local dev
app.use(cors({
  origin: (origin, cb) => {
    const allowed = [
      'https://sorehari.my.id',
      'https://ammang.my.id',
      'http://localhost:3000',
      'http://localhost:3001',
      'http://192.168.100.254:3001',
    ];
    if (!origin || allowed.includes(origin)) cb(null, true);
    else cb(null, false);
  },
  credentials: true,
}));

app.use(express.json());

// Static: frontend
app.use(express.static(path.join(__dirname, 'public')));

// API: session management
app.use('/api', sessionsRouter);

// TUS: file upload — catch-all middleware for /files/*
app.use('/files', (req, res) => handleTus(req, res));

// Health
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'sorehari-upload', timestamp: new Date().toISOString() });
});

// SPA fallback
app.get('/s/:token', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`[Sorehari Upload] Running on port ${PORT}`);
  console.log(`[Sorehari Upload] Upload dir: ${path.join(__dirname, process.env.UPLOAD_DIR || 'uploads')}`);
});
