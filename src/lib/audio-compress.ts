/** Shrink a lecture recording in the browser: mono, 16 kHz, low-bitrate MP3 sized to fit Gemini's inline limit. */
export const SAFE_BYTES = 14 * 1024 * 1024; // base64 adds ~33%, keeps request under ~20MB

export async function compressAudio(file: File, onProgress?: (p: number) => void): Promise<File> {
  const ctx = new AudioContext();
  const buf = await ctx.decodeAudioData(await file.arrayBuffer());
  void ctx.close();
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.ceil(buf.duration * rate), rate);
  const src = off.createBufferSource();
  src.buffer = buf; src.connect(off.destination); src.start();
  const pcm = (await off.startRendering()).getChannelData(0);

  const kbps = Math.max(8, Math.min(32, Math.floor((SAFE_BYTES * 8) / buf.duration / 1000 / 8) * 8));
  const { Mp3Encoder } = await import("@breezystack/lamejs");
  const enc = new Mp3Encoder(1, rate, kbps);
  const block = 1152 * 20;
  const out: BlobPart[] = [];
  const i16 = new Int16Array(block);
  for (let i = 0; i < pcm.length; i += block) {
    const n = Math.min(block, pcm.length - i);
    for (let j = 0; j < n; j++) { const s = Math.max(-1, Math.min(1, pcm[i + j]!)); i16[j] = s < 0 ? s * 0x8000 : s * 0x7fff; }
    const mp3 = enc.encodeBuffer(i16.subarray(0, n));
    if (mp3.length) out.push(new Uint8Array(mp3));
    if (i % (block * 50) === 0) { onProgress?.(i / pcm.length); await new Promise((r) => setTimeout(r, 0)); }
  }
  const end = enc.flush();
  if (end.length) out.push(new Uint8Array(end));
  onProgress?.(1);
  return new File(out, file.name.replace(/\.\w+$/, "") + ".mp3", { type: "audio/mpeg" });
}
