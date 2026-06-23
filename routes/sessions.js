const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../db');

const ADMIN_KEY = process.env.ADMIN_KEY || 'sorehari-admin-key-change-me';

// Middleware: admin auth
function requireAdmin(req, res, next) {
  const key = req.headers['x-admin-key'];
  if (key !== ADMIN_KEY) return res.status(401).json({ error: 'Unauthorized' });
  next();
}

// POST /api/sessions — create upload session
router.post('/sessions', requireAdmin, (req, res) => {
  try {
    const { session_name, freelancer_name, password, max_files, max_size_mb, expires_at } = req.body;

    if (!session_name || !password) {
      return res.status(400).json({ error: 'session_name & password required' });
    }

    const token = crypto.randomBytes(16).toString('hex');
    const password_hash = crypto.createHash('sha256').update(password).digest('hex');

    const stmt = db.prepare(`
      INSERT INTO upload_sessions (token, session_name, freelancer_name, password_hash, max_files, max_size_mb, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      token,
      session_name,
      freelancer_name || null,
      password_hash,
      max_files || 20,
      max_size_mb || 500,
      expires_at || null
    );

    const session = db.prepare('SELECT * FROM upload_sessions WHERE id = ?').get(result.lastInsertRowid);

    res.json({
      ...session,
      password_hash: undefined,
      upload_url: `/s/${token}`,
      password: password, // return once for admin to share
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/sessions — list all sessions
router.get('/sessions', requireAdmin, (req, res) => {
  try {
    const sessions = db.prepare(`
      SELECT s.*, 
        (SELECT COUNT(*) FROM uploaded_files WHERE session_id = s.id) as file_count,
        (SELECT COALESCE(SUM(size_bytes), 0) FROM uploaded_files WHERE session_id = s.id) as total_size
      FROM upload_sessions s
      WHERE s.is_active = 1
      ORDER BY s.created_at DESC
    `).all();

    res.json({ data: sessions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/sessions/:id/files — list files in session
router.get('/sessions/:id/files', requireAdmin, (req, res) => {
  try {
    const session = db.prepare('SELECT * FROM upload_sessions WHERE id = ? AND is_active = 1').get(req.params.id);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    const files = db.prepare('SELECT * FROM uploaded_files WHERE session_id = ? ORDER BY uploaded_at DESC').all(req.params.id);

    res.json({ session, data: files });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/sessions/:id — deactivate session
router.delete('/sessions/:id', requireAdmin, (req, res) => {
  try {
    db.prepare('UPDATE upload_sessions SET is_active = 0 WHERE id = ?').run(req.params.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/sessions/:token/verify — verify password (freelancer login)
router.post('/sessions/:token/verify', (req, res) => {
  try {
    const { password } = req.body;
    if (!password) return res.status(400).json({ error: 'Password required' });

    const session = db.prepare('SELECT * FROM upload_sessions WHERE token = ? AND is_active = 1').get(req.params.token);
    if (!session) return res.status(404).json({ error: 'Session not found' });

    // Check expiry
    if (session.expires_at && new Date(session.expires_at) < new Date()) {
      return res.status(410).json({ error: 'Session expired' });
    }

    const hash = crypto.createHash('sha256').update(password).digest('hex');
    if (hash !== session.password_hash) {
      return res.status(401).json({ error: 'Wrong password' });
    }

    // Check file count
    const fileCount = db.prepare('SELECT COUNT(*) as c FROM uploaded_files WHERE session_id = ?').get(session.id).c;

    res.json({
      success: true,
      session: {
        id: session.id,
        session_name: session.session_name,
        freelancer_name: session.freelancer_name,
        max_files: session.max_files,
        max_size_mb: session.max_size_mb,
        files_uploaded: fileCount,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
