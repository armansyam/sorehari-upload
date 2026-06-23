const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const CHAT_ID = process.env.TELEGRAM_CHAT_ID;

function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB';
  if (bytes < 1073741824) return (bytes / 1048576).toFixed(1) + ' MB';
  return (bytes / 1073741824).toFixed(2) + ' GB';
}

async function notifyUploadComplete(session, files) {
  if (!BOT_TOKEN || !CHAT_ID) {
    console.log('[Telegram] BOT_TOKEN or CHAT_ID not set, skipping notification');
    return;
  }

  const totalSize = files.reduce((a, f) => a + f.size_bytes, 0);
  const fileList = files.map(f => `  • ${f.original_name} (${formatSize(f.size_bytes)})`).join('\n');

  const msg =
    `📤 *File Upload Complete*\n\n` +
    `📋 Session: ${session.session_name}\n` +
    `👤 Freelancer: ${session.freelancer_name || '-'}\n` +
    `📁 Files: ${files.length}\n` +
    `💾 Total: ${formatSize(totalSize)}\n\n` +
    fileList;

  try {
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: CHAT_ID,
        text: msg,
        parse_mode: 'Markdown',
      }),
    });
    const data = await res.json();
    if (!data.ok) console.error('[Telegram] Send failed:', data.description);
  } catch (err) {
    console.error('[Telegram] Error:', err.message);
  }
}

module.exports = { notifyUploadComplete };
