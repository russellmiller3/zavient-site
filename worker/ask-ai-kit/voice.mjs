import { json, text, uuid } from './common.mjs';

const MAX_AUDIO = 2 * 1024 * 1024;
const AUDIO_TYPES = new Set(['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/x-wav']);

async function limitedBody(request, limit) {
  if (!request.body || Number(request.headers.get('Content-Length')) > limit) return null;
  const reader = request.body.getReader();
  const chunks = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function underLimit(db, ip) {
  const minute = Math.floor(Date.now() / 60_000);
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(minute + ':' + ip));
  const key = btoa(String.fromCharCode(...new Uint8Array(hash)));
  const [, count] = await db.batch([
    db.prepare('DELETE FROM ask_ai_voice_limits WHERE minute < ?').bind(minute),
    db.prepare(`
      INSERT INTO ask_ai_voice_limits (key, minute, requests) VALUES (?, ?, 1)
      ON CONFLICT(key) DO UPDATE SET requests = requests + 1 WHERE requests < 12
      RETURNING requests
    `).bind(key, minute),
  ]);
  return Boolean(count.results.length);
}

export async function voice({ request, env = {} }) {
  const db = env.ASK_AI_DB;
  if (!db || typeof env.AI?.run !== 'function') return json({ error: 'Voice is unavailable' }, 503);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'Invalid origin' }, 403);

  const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  const transcribe = AUDIO_TYPES.has(type);
  if (!transcribe && type !== 'application/json') return json({ error: 'Unsupported voice request' }, 415);
  try {
    if (!await underLimit(db, request.headers.get('CF-Connecting-IP') || 'local')) {
      return json({ error: 'Too many voice requests. Try again in a minute.' }, 429);
    }
    const bytes = await limitedBody(request, transcribe ? MAX_AUDIO : 1024);
    if (!bytes) return json({ error: 'Voice request is too large' }, 413);
    if (!bytes.length) return json({ error: 'No voice input was received' }, 400);
    if (transcribe) {
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 32768) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
      }
      const result = await env.AI.run('@cf/openai/whisper-large-v3-turbo', {
        audio: btoa(binary), task: 'transcribe', language: 'en', vad_filter: true,
      });
      return json({ transcript: text(result?.text, 1000) });
    }

    let payload;
    try { payload = JSON.parse(new TextDecoder().decode(bytes)); } catch {
      return json({ error: 'Invalid voice request' }, 400);
    }
    const conversationId = uuid(payload?.conversationId);
    const turnId = uuid(payload?.turnId);
    if (!conversationId || !turnId) return json({ error: 'Choose a recorded chat reply to read' }, 400);
    const turn = await db.prepare('SELECT reply FROM ask_ai_transcript_turns WHERE conversation_id = ? AND id = ?')
      .bind(conversationId, turnId).first();
    const answer = turn?.reply && text(JSON.parse(turn.reply).answer, 4000).replace(/\*\*/g, '');
    if (!answer) return json({ error: 'Chat reply not found' }, 404);
    const audio = await env.AI.run('@cf/deepgram/aura-2-en', {
      text: answer, speaker: 'draco', encoding: 'mp3',
    });
    if (!(audio instanceof ReadableStream)) throw new Error('Expected MPEG audio stream');
    return new Response(audio, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } });
  } catch {
    console.error(JSON.stringify({ event: transcribe ? 'ask_ai_dictation_failed' : 'ask_ai_read_aloud_failed' }));
    return json({ error: transcribe ? 'Could not transcribe the recording. Try again or type your question.' : 'Could not play the reply. Try again.' }, 502);
  }
}
