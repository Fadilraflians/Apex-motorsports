/* Rekam suara komentator balapan dengan ElevenLabs (text-to-speech), sekali saja, lalu simpan sebagai MP3 statis.

   Pakai : ELEVENLABS_API_KEY=... node scripts/generate_commentary.mjs [id|en ...] [--force]
           (kunci juga dibaca dari .env.local: ELEVENLABS_API_KEY=...)
   Hasil : public/audio/commentary/{bahasa}/{kunci}.mp3 + manifest.json (dipakai components/race-commentator.tsx)

   Suara : pria dari pustaka suara ElevenLabs bergaya penyiar olahraga (bukan tiruan komentator sungguhan).
           Ganti dengan ELEVENLABS_VOICE_ID=... atau ELEVENLABS_VOICE_NAME=... (nama di pustaka suara akunmu). */
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const env = { ...process.env };
const local = path.join(root, '.env.local');
if (fs.existsSync(local)) {
  for (const line of fs.readFileSync(local, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?([^"]*)"?\s*$/);
    if (match && !env[match[1]]) env[match[1]] = match[2];
  }
}
const key = env.ELEVENLABS_API_KEY;
if (!key) {
  console.error('ELEVENLABS_API_KEY belum diisi (variabel lingkungan atau .env.local).');
  process.exit(1);
}
const args = process.argv.slice(2);
const force = args.includes('--force');
const languages = args.filter(a => !a.startsWith('--'));
const lines = JSON.parse(fs.readFileSync(path.join(root, 'lib', 'commentary-lines.json'), 'utf8'));
const API = 'https://api.elevenlabs.io/v1';
const headers = { 'xi-api-key': key, 'Content-Type': 'application/json' };

async function pickVoice() {
  if (env.ELEVENLABS_VOICE_ID) return { id: env.ELEVENLABS_VOICE_ID, name: env.ELEVENLABS_VOICE_ID };
  const response = await fetch(`${API}/voices`, { headers });
  if (!response.ok) throw new Error(`daftar suara gagal: ${response.status} ${await response.text()}`);
  const { voices } = await response.json();
  const wanted = env.ELEVENLABS_VOICE_NAME?.toLowerCase();
  const male = voices.filter(v => (v.labels?.gender ?? '').toLowerCase() === 'male');
  const score = v => {
    const text = `${v.name} ${Object.values(v.labels ?? {}).join(' ')} ${v.description ?? ''}`.toLowerCase();
    return (/sport|commentat|broadcast|announc/.test(text) ? 4 : 0) + (/british/.test(text) ? 2 : 0)
      + (/news|presenter|authoritative|energetic|intense/.test(text) ? 1 : 0);
  };
  const voice = (wanted && voices.find(v => v.name.toLowerCase().includes(wanted)))
    ?? [...male].sort((a, b) => score(b) - score(a))[0] ?? voices[0];
  if (!voice) throw new Error('tidak ada suara di akun ElevenLabs');
  return { id: voice.voice_id, name: voice.name };
}

const voice = await pickVoice();
console.log(`Suara: ${voice.name} (${voice.id})`);
for (const language of languages.length ? languages : Object.keys(lines)) {
  const table = lines[language];
  if (!table) continue;
  const out = path.join(root, 'public', 'audio', 'commentary', language);
  fs.mkdirSync(out, { recursive: true });
  const done = [];
  for (const [name, text] of Object.entries(table)) {
    const file = path.join(out, `${name}.mp3`);
    if (!force && fs.existsSync(file) && fs.statSync(file).size > 1000) {
      done.push(name);
      continue;
    }
    const response = await fetch(`${API}/text-to-speech/${voice.id}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        text,
        model_id: 'eleven_multilingual_v2',
        language_code: language,
        // Ekspresif dan bersemangat seperti siaran balap langsung.
        voice_settings: { stability: 0.32, similarity_boost: 0.8, style: 0.65, use_speaker_boost: true },
      }),
    });
    if (!response.ok) {
      console.error(`  ${language}/${name} gagal: ${response.status} ${(await response.text()).slice(0, 200)}`);
      if (response.status === 401 || response.status === 402 || response.status === 429) break;
      continue;
    }
    fs.writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    done.push(name);
    console.log(`  ${language}/${name}`);
  }
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ voice: voice.name, keys: done }, null, 1));
  console.log(`${language}: ${done.length}/${Object.keys(table).length} klip`);
}
