const path = require('path');
const fs = require('fs');
const { Server } = require('@tus/server');
const { FileStore } = require('@tus/file-store');
const crypto = require('crypto');
const db = require('../db');
const { notifyUploadComplete } = require('../utils/telegram');

const UPLOAD_DIR = path.join(__dirname, '..', process.env.UPLOAD_DIR || 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const tusServer = new Server({
  path: '/files',
  datastore: new FileStore({
    directory: UPLOAD_DIR,
  }),

  // v2 API: namingFunction (not generateFilename)
  namingFunction: (req, metadata) => {
    const ext = metadata?.filename ? path.extname(metadata.filename) : '';
    return `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  },

  // v2 API: onUploadCreate — runs before upload is saved, validates session
  onUploadCreate: async (req, upload) => {
    const sessionToken = upload?.metadata?.session_token;
    if (!sessionToken) {
      throw { status_code: 400, body: JSON.stringify({ error: 'session_token required' }) };
    }

    const session = db.prepare('SELECT * FROM upload_sessions WHERE token = ? AND is_active = 1').get(sessionToken);
    if (!session) {
      throw { status_code: 404, body: JSON.stringify({ error: 'Session not found' }) };
    }

    if (session.expires_at && new Date(session.expires_at) < new Date()) {
      throw { status_code: 410, body: JSON.stringify({ error: 'Session expired' }) };
    }

    const fileCount = db.prepare('SELECT COUNT(*) as c FROM uploaded_files WHERE session_id = ?').get(session.id).c;
    if (fileCount >= session.max_files) {
      throw { status_code: 400, body: JSON.stringify({ error: `Max ${session.max_files} files reached` }) };
    }

    // Inject session_id into metadata for onUploadFinish
    upload.metadata.session_id = String(session.id);
    return upload;
  },

  // v2 API: onUploadFinish — save to DB + notify
  onUploadFinish: async (req, upload) => {
    try {
      const sessionId = parseInt(upload.metadata.session_id);
      const session = db.prepare('SELECT * FROM upload_sessions WHERE id = ?').get(sessionId);
      if (!session) {
        console.error('[TUS] Session not found:', sessionId);
        return {};
      }

      const storedName = upload.id;
      const originalName = upload.metadata.filename || 'unknown';
      const mimeType = upload.metadata.filetype || null;
      const sizeBytes = upload.size;

      db.prepare(`
        INSERT INTO uploaded_files (session_id, original_name, stored_name, size_bytes, mime_type)
        VALUES (?, ?, ?, ?, ?)
      `).run(sessionId, originalName, storedName, sizeBytes, mimeType);

      const files = db.prepare('SELECT * FROM uploaded_files WHERE session_id = ?').all(sessionId);
      notifyUploadComplete(session, files);

      console.log(`[TUS] Uploaded: ${originalName} (${(sizeBytes / 1048576).toFixed(1)} MB) → ${session.session_name}`);
    } catch (err) {
      console.error('[TUS] onUploadFinish error:', err.message);
    }

    return {};
  },
});

// Express handler
function handleTus(req, res) {
  const tusPath = req.url.replace(/^\/files/, '') || '/';
  req.url = tusPath;
  tusServer.handle(req, res);
}

module.exports = { handleTus, UPLOAD_DIR };
