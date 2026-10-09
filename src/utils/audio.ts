import { jsPDF } from 'jspdf';

/**
 * Formats raw 16-bit mono PCM bytes into a standard playable RIFF WAV Blob
 */
export function pcmToWavBlob(pcmBase64: string, sampleRate = 24000): Blob {
  const binaryString = atob(pcmBase64);
  const len = binaryString.length;
  const buffer = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    buffer[i] = binaryString.charCodeAt(i);
  }

  const wavHeader = new ArrayBuffer(44);
  const view = new DataView(wavHeader);

  // "RIFF" chunk descriptor
  view.setUint32(0, 0x52494646, false);
  // Total file size minus 8 bytes RIFF header
  view.setUint32(4, 36 + buffer.length, true);
  // "WAVE" format
  view.setUint32(8, 0x57415645, false);
  // "fmt " subchunk
  view.setUint32(12, 0x666d7420, false);
  // Subchunk1Size (16 for PCM)
  view.setUint32(16, 16, true);
  // AudioFormat (1 for PCM)
  view.setUint16(20, 1, true);
  // NumChannels (1 = mono)
  view.setUint16(22, 1, true);
  // SampleRate
  view.setUint32(24, sampleRate, true);
  // ByteRate = SampleRate * NumChannels * BitsPerSample/8
  view.setUint32(28, sampleRate * 2, true);
  // BlockAlign = NumChannels * BitsPerSample/8
  view.setUint16(32, 2, true);
  // BitsPerSample
  view.setUint16(34, 16, true);
  // "data" subchunk
  view.setUint32(36, 0x64617461, false);
  // Subchunk2Size
  view.setUint32(40, buffer.length, true);

  return new Blob([wavHeader, buffer], { type: 'audio/wav' });
}

/**
 * Robustly converts any File or Blob to base64 string
 */
export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(blob);
    reader.onloadend = () => {
      const result = reader.result as string;
      if (result && result.includes(',')) {
        resolve(result.split(',')[1]);
      } else {
        reject(new Error('Failed to encode audio data into base64.'));
      }
    };
    reader.onerror = (err) => reject(err);
  });
}

export interface AudioChunkPayload {
  base64: string;
  mimeType: string;
  durationSeconds: number;
}

/**
 * Detects accurate MIME type from file.type or file extension
 */
export function getAudioMimeType(file: File): string {
  if (file.type && file.type.trim()) {
    const clean = file.type.split(';')[0].trim().toLowerCase();
    if (clean.startsWith('audio/') || clean === 'video/webm' || clean === 'video/mp4') {
      return clean;
    }
  }
  const ext = file.name.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'wav': return 'audio/wav';
    case 'mp3': return 'audio/mp3';
    case 'm4a': return 'audio/mp4';
    case 'mp4': return 'audio/mp4';
    case 'aac': return 'audio/aac';
    case 'ogg': return 'audio/ogg';
    case 'oga': return 'audio/ogg';
    case 'flac': return 'audio/flac';
    case 'webm': return 'audio/webm';
    case 'weba': return 'audio/webm';
    case 'opus': return 'audio/ogg';
    default: return 'audio/mp3';
  }
}

/**
 * Optimizes an audio File (any size or format: MP3, WAV, M4A, OGG, AAC, FLAC, WEBM)
 * for fast, reliable Gemini transcription without hitting API inlineData limits.
 */
export async function prepareAudioForTranscription(
  file: File,
  chunkDurationSec = 75 // 75 seconds per chunk: optimal duration for sub-2s Gemini STT latency
): Promise<AudioChunkPayload[]> {
  const mimeType = getAudioMimeType(file);

  // If the file is small (under 1.5MB, ~45-60s), transfer directly without lossy re-encoding or browser codec decode overhead
  if (file.size <= 1.5 * 1024 * 1024) {
    try {
      const base64 = await blobToBase64(file);
      return [
        {
          base64,
          mimeType,
          durationSeconds: 0,
        },
      ];
    } catch (err) {
      console.warn("Direct file base64 read failed, falling back to Web Audio decoding:", err);
    }
  }

  // For larger files (>1.5MB), downsample to 16kHz mono WAV segments
  try {
    const arrayBuffer = await file.arrayBuffer();
    const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtxClass) {
      throw new Error("Web Audio API not supported in this browser");
    }
    const audioCtx = new AudioCtxClass();
    const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
    await audioCtx.close();

    const targetSampleRate = 16000;
    const originalLength = audioBuffer.length;
    const originalSampleRate = audioBuffer.sampleRate;
    const numChannels = audioBuffer.numberOfChannels;

    // Mix down all channels to mono
    const monoData = new Float32Array(originalLength);
    for (let c = 0; c < numChannels; c++) {
      const channel = audioBuffer.getChannelData(c);
      for (let i = 0; i < originalLength; i++) {
        monoData[i] += channel[i] / numChannels;
      }
    }

    const samplesPerChunk = Math.floor(chunkDurationSec * originalSampleRate);
    const numChunks = Math.max(1, Math.ceil(originalLength / samplesPerChunk));
    const results: AudioChunkPayload[] = [];

    for (let chunkIdx = 0; chunkIdx < numChunks; chunkIdx++) {
      const startSample = chunkIdx * samplesPerChunk;
      const endSample = Math.min(originalLength, startSample + samplesPerChunk);
      const chunkLen = endSample - startSample;
      if (chunkLen <= 0) continue;

      const chunkMono = monoData.subarray(startSample, endSample);
      const targetChunkLength = Math.round(chunkLen * (targetSampleRate / originalSampleRate));

      // Resample to 16kHz
      const resampled = new Float32Array(targetChunkLength);
      const ratio = chunkLen / targetChunkLength;
      for (let i = 0; i < targetChunkLength; i++) {
        const srcIndex = i * ratio;
        const indexFloor = Math.floor(srcIndex);
        const indexCeil = Math.min(chunkLen - 1, indexFloor + 1);
        const fraction = srcIndex - indexFloor;
        resampled[i] = chunkMono[indexFloor] * (1 - fraction) + chunkMono[indexCeil] * fraction;
      }

      // Convert to 16-bit PCM
      const pcm16 = new Int16Array(targetChunkLength);
      for (let i = 0; i < targetChunkLength; i++) {
        const s = Math.max(-1, Math.min(1, resampled[i]));
        pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }

      // Build standard WAV file header
      const wavHeader = new ArrayBuffer(44);
      const view = new DataView(wavHeader);
      view.setUint32(0, 0x52494646, false); // "RIFF"
      view.setUint32(4, 36 + pcm16.byteLength, true);
      view.setUint32(8, 0x57415645, false); // "WAVE"
      view.setUint32(12, 0x666d7420, false); // "fmt "
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true); // PCM
      view.setUint16(22, 1, true); // 1 channel (mono)
      view.setUint32(24, targetSampleRate, true);
      view.setUint32(28, targetSampleRate * 2, true);
      view.setUint16(32, 2, true);
      view.setUint16(34, 16, true);
      view.setUint32(36, 0x64617461, false); // "data"
      view.setUint32(40, pcm16.byteLength, true);

      const wavBlob = new Blob([wavHeader, pcm16.buffer], { type: 'audio/wav' });
      const base64 = await blobToBase64(wavBlob);
      results.push({
        base64,
        mimeType: 'audio/wav',
        durationSeconds: chunkLen / originalSampleRate,
      });
    }

    return results;
  } catch (err) {
    console.warn("Audio downsampling failed, falling back to direct transfer:", err);
    const base64 = await blobToBase64(file);
    return [
      {
        base64,
        mimeType,
        durationSeconds: 0,
      },
    ];
  }
}

/**
 * Exports text content as a plain text file (.txt)
 */
export function exportToTxt(text: string, fileName = 'transcription.txt'): void {
  if (!text) return;
  const blob = new Blob(['\ufeff', text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Exports text content as a formatted Microsoft Word document (.doc)
 */
export function exportToWord(text: string, fileName = 'transcription.doc'): void {
  if (!text) return;

  const header = `<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head>
  <meta charset="utf-8">
  <title>PolyglotScribe Export</title>
  <style>
    body { font-family: 'Calibri', 'Nyala', 'Abyssinica SIL', 'Segoe UI', Tahoma, sans-serif; font-size: 13pt; line-height: 1.6; color: #1e293b; padding: 20pt; }
    h1 { color: #4338ca; font-size: 18pt; border-bottom: 2pt solid #e2e8f0; padding-bottom: 6pt; margin-bottom: 16pt; }
    .content { white-space: pre-wrap; }
    .footer { margin-top: 30pt; font-size: 9pt; color: #64748b; border-top: 1pt solid #e2e8f0; padding-top: 6pt; }
  </style>
</head><body>
  <h1>PolyglotScribe Document</h1>
  <div class="content">${text.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')}</div>
  <div class="footer">Generated by PolyglotScribe • Horn of Africa Speech Dictator & Voice Synthesis</div>
</body></html>`;

  const blob = new Blob(['\ufeff', header], { type: 'application/msword;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Print via styled hidden iframe (preserves native Amharic/Ge'ez script rendering)
 */
function printDocument(text: string, title = 'PolyglotScribe Document'): void {
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc) return;

  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <title>${title}</title>
    <style>
      @page { margin: 20mm; }
      body { font-family: 'Nyala', 'Abyssinica SIL', 'Segoe UI', system-ui, sans-serif; font-size: 13pt; line-height: 1.7; color: #1e293b; padding: 20px; }
      h1 { color: #4338ca; font-size: 18pt; border-bottom: 2px solid #e2e8f0; padding-bottom: 8px; margin-bottom: 16px; }
      .meta { font-size: 10pt; color: #64748b; margin-bottom: 20px; }
      .content { white-space: pre-wrap; word-break: break-word; font-size: 13pt; }
      .footer { margin-top: 30pt; font-size: 9pt; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 8px; }
    </style>
  </head>
  <body>
    <h1>PolyglotScribe Document</h1>
    <div class="meta">Exported on ${new Date().toLocaleDateString()}</div>
    <div class="content">${text.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')}</div>
    <div class="footer">Exported via PolyglotScribe • Horn of Africa Speech & Voice Synthesis</div>
  </body>
</html>`);
  doc.close();

  iframe.contentWindow?.focus();
  setTimeout(() => {
    iframe.contentWindow?.print();
    setTimeout(() => {
      document.body.removeChild(iframe);
    }, 1200);
  }, 350);
}

/**
 * Exports text content to PDF
 */
export function exportToPDF(text: string, fileName = 'transcription.pdf', onDone?: () => void): void {
  if (!text) return;
  
  // Amharic (Ge'ez script) requires Unicode font rendering; standard jsPDF fonts only support Latin-1
  if (/[\u1200-\u137F]/.test(text)) {
    printDocument(text, fileName.replace(/\.pdf$/i, ''));
    if (onDone) onDone();
    return;
  }

  try {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'pt',
      format: 'letter'
    });
    
    // Title
    doc.setFontSize(18);
    doc.setTextColor(67, 56, 202); // Indigo 700
    doc.text("PolyglotScribe", 40, 50);
    
    // Subtitle
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139); // Slate 500
    doc.text("Horn of Africa Speech & Voice Document", 40, 65);
    
    // Date
    doc.text(new Date().toLocaleDateString(), 500, 50);
    
    // Line separator
    doc.setDrawColor(226, 232, 240); // Slate 200
    doc.setLineWidth(2);
    doc.line(40, 75, 570, 75);
    
    // Body Text
    doc.setFontSize(12);
    doc.setTextColor(30, 41, 59); // Slate 800
    
    // Split text into lines that fit the page width
    const splitText = doc.splitTextToSize(text, 530);
    
    // Pagination logic
    let y = 100;
    const pageHeight = doc.internal.pageSize.getHeight();
    
    for (let i = 0; i < splitText.length; i++) {
      if (y > pageHeight - 60) {
        doc.addPage();
        y = 50;
      }
      doc.text(splitText[i], 40, y);
      y += 18;
    }
    
    // Footer
    doc.setFontSize(9);
    doc.setTextColor(148, 163, 184); // Slate 400
    doc.text("Exported via PolyglotScribe", 40, pageHeight - 30);
    
    doc.save(fileName);
    if (onDone) onDone();
  } catch (err) {
    console.error("PDF Export failed, falling back to print:", err);
    printDocument(text, fileName.replace(/\.pdf$/i, ''));
    if (onDone) onDone();
  }
}
