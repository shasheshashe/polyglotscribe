import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Modality } from "@google/genai";
import dotenv from "dotenv";

dotenv.config();

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured in the server environment.");
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Support large payloads for audio transcription (~100MB file = ~133MB base64)
  app.use(express.json({ limit: "200mb" }));
  app.use(express.urlencoded({ extended: true, limit: "200mb" }));

  // Health check
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "PolyglotScribe" });
  });


  // Helper for fast language detection from text
  function quickDetectLanguage(text: string): "am-ET" | "om-ET" | "en-US" {
    if (/[\u1200-\u137F]/.test(text)) {
      return "am-ET";
    }
    const lower = text.toLowerCase();
    const oromooWords = [
      "fi", "hanga", "waan", "akka", "kana", "isa", "ishee", "gara", 
      "keessa", "biyya", "nama", "jedhe", "jedhu", "dhugaa", "haala", 
      "guyyaa", "galatoomaa", "akkam", "nagaan", "fayyaa", "obbo", "aadde", "hin", "yoo", "barumsa"
    ];
    const words = lower.split(/\s+/);
    const hasOromooWord = words.some(w => oromooWords.includes(w));
    if (hasOromooWord || /['’][a-z]/i.test(lower)) {
      return "om-ET";
    }
    return "en-US";
  }

  // Model circuit breaker: Track models that have exceeded quota (HTTP 429) to avoid delays
  const exhaustedModels = new Map<string, number>();

  function isModelExhausted(model: string): boolean {
    const until = exhaustedModels.get(model);
    if (!until) return false;
    if (Date.now() > until) {
      exhaustedModels.delete(model);
      return false;
    }
    return true;
  }

  function markModelExhausted(model: string, durationMs = 10 * 60 * 1000) {
    exhaustedModels.set(model, Date.now() + durationMs);
  }

  // Robust multi-model runner for text-based generation tasks
  async function generateTextWithFallback(
    ai: any,
    preferredModels: string[],
    contents: any,
    config?: any,
    timeoutMs = 15000
  ): Promise<{ text: string; modelUsed: string }> {
    const available = preferredModels.filter((m) => !isModelExhausted(m));
    const queue = available.length > 0 ? available : preferredModels;

    let lastError: any = null;
    for (const model of queue) {
      try {
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error(`Timeout after ${timeoutMs / 1000}s on ${model}`)), timeoutMs)
        );

        const generatePromise = ai.models.generateContent({
          model,
          contents,
          config,
        });

        const response: any = await Promise.race([generatePromise, timeoutPromise]);
        const text = response?.text?.trim() || "";
        if (text) {
          return { text, modelUsed: model };
        }
      } catch (err: any) {
        lastError = err;
        const errMsg = err?.message || String(err);
        if (err?.status === 429 || /429|quota|RESOURCE_EXHAUSTED/i.test(errMsg)) {
          console.warn(`Model ${model} hit quota limit, pausing for 10m:`, errMsg.slice(0, 100));
          markModelExhausted(model, 10 * 60 * 1000);
        } else {
          console.warn(`Model ${model} request failed, trying next:`, errMsg.slice(0, 100));
        }
      }
    }

    throw lastError || new Error("All language models are currently unavailable.");
  }
  function extractTranscriptionText(response: any): string {
    if (!response) return "";

    // Direct text property on SDK response
    if (typeof response.text === "string" && response.text.trim()) {
      return response.text.trim();
    }

    // Check candidate content parts (e.g., gemini-3.5-transcribe audioTranscription part)
    const candidate = response.candidates?.[0];
    if (!candidate?.content?.parts) return "";

    const segments: string[] = [];
    for (const part of candidate.content.parts) {
      if (typeof part === "string" && part.trim()) {
        segments.push(part.trim());
      } else if (part?.text && typeof part.text === "string" && part.text.trim()) {
        segments.push(part.text.trim());
      } else if (part?.audioTranscription?.text && typeof part.audioTranscription.text === "string" && part.audioTranscription.text.trim()) {
        segments.push(part.audioTranscription.text.trim());
      } else if (part?.audioTranscription?.transcript && typeof part.audioTranscription.transcript === "string" && part.audioTranscription.transcript.trim()) {
        segments.push(part.audioTranscription.transcript.trim());
      }
    }

    return segments.join(" ").trim();
  }

  // API Route: Language Detection
  app.post("/api/detect-language", async (req, res) => {
    try {
      const { text } = req.body;
      if (!text || typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "Text is required for language detection." });
        return;
      }

      // Fast path: if text has Ge'ez script, it's Amharic
      if (/[\u1200-\u137F]/.test(text)) {
        res.json({ language: "am-ET" });
        return;
      }

      const ai = getGeminiClient();
      const systemInstruction = `Analyze the given text and determine if it is Afaan Oromoo, Amharic, or English.\nReturn strictly ONLY one of the following codes depending on the detected language:\n- 'om-ET' if it is Afaan Oromoo\n- 'am-ET' if it is Amharic\n- 'en-US' if it is English\nIf you are unsure, default to 'en-US'. Do not return any other text.`;

      let detectedLang = "en-US";
      try {
        const { text: resultText } = await generateTextWithFallback(
          ai,
          ["gemini-3.6-flash", "gemini-3.1-flash-lite", "gemini-3.8-flash"],
          text,
          {
            systemInstruction,
            temperature: 0.1,
          },
          8000
        );
        detectedLang = resultText.trim() || "en-US";
      } catch (err) {
        detectedLang = quickDetectLanguage(text);
      }

      // Basic validation to ensure we only return expected codes
      if (!["om-ET", "am-ET", "en-US"].includes(detectedLang)) {
        detectedLang = quickDetectLanguage(text);
      }

      res.json({ language: detectedLang });
    } catch (error) {
      console.error("Detect Language API error:", error);
      res.status(500).json({ error: "Failed to detect language." });
    }
  });

  // API Route: Translation
  app.post("/api/translate", async (req, res) => {
    try {
      const { text, sourceLang, targetLang, modelPreference } = req.body;
      if (!text || typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "Text is required for translation." });
        return;
      }

      const ai = getGeminiClient();
      const systemInstruction = `You are an expert native linguist and conceptual translator in Horn of Africa languages (specifically Afaan Oromoo and Amharic) as well as English.
Your goal is to provide a PERFECT, natural-sounding translation from ${sourceLang || "the source language"} to ${targetLang || "the target language"}.
Instead of just translating word-for-word, you must FIRST deeply understand the underlying ideas, concepts, and context of the text. Then, express those exact same ideas in the target language in a way that sounds perfectly native, fluid, and authentic to a local speaker.

Crucial Rules:
1. Translate the IDEA and MEANING perfectly. Do not output awkward literal translations.
2. Preserve formatting strictly (including stanza line breaks, poem verses, spacing, numbers).
3. CRITICAL: You MUST apply highly accurate, grammatically correct punctuation (commas, periods, question marks, exclamation marks) appropriate for the target language based on the semantic structure of the text.
4. Maintain natural conversational idioms, cultural nuance, and authentic tone.
5. Return ONLY the translated text without extra introductory commentary or markdown fences.`;

      const preferredModels = modelPreference === "gemini-3.1-flash-lite"
        ? ["gemini-3.1-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash"]
        : ["gemini-3.6-flash", "gemini-3.1-flash-lite", "gemini-3.8-flash"];

      const { text: translated } = await generateTextWithFallback(
        ai,
        preferredModels,
        text,
        {
          systemInstruction,
          temperature: 0.3,
        },
        18000
      );

      res.json({ translatedText: translated });
    } catch (error: any) {
      console.error("Translation API error:", error);
      res.status(500).json({
        error: error?.message || "Failed to translate text. Please try again.",
      });
    }
  });

  // API Route: AI Text Enhancement & Summarization
  app.post("/api/ai-enhance", async (req, res) => {
    try {
      const { text, action = "polish", lang = "en-US" } = req.body;
      if (!text || typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "Text is required for AI enhancement." });
        return;
      }

      const ai = getGeminiClient();
      let prompt = "";
      if (action === "summarize") {
        prompt = `You are an expert executive scribe. Provide a concise, crystal-clear executive summary of the following text in its original language (${lang}). Highlight the key themes, conclusions, and core message without fluff. Return ONLY the summary:\n\n${text}`;
      } else if (action === "bullet-points") {
        prompt = `Extract the essential key points, actions, and takeaways from the following text in its original language (${lang}). Format strictly as a clean, formatted bullet-point list. Return ONLY the list:\n\n${text}`;
      } else {
        // polish
        prompt = `You are a master linguistic editor for Horn of Africa languages and English. Polish the following text by fixing grammatical imperfections, enhancing vocabulary rhythm, correcting typos, and inserting perfect punctuation while 100% preserving the original speaker's meaning and tone. Return ONLY the polished text:\n\n${text}`;
      }

      const { text: enhancedText } = await generateTextWithFallback(
        ai,
        ["gemini-3.6-flash", "gemini-3.1-flash-lite", "gemini-3.8-flash"],
        prompt,
        { temperature: 0.3 },
        20000
      );

      res.json({ enhancedText });
    } catch (error: any) {
      console.error("AI Enhance error:", error);
      res.status(500).json({ error: error?.message || "Failed to enhance text." });
    }
  });

  // API Route: Text-To-Speech (TTS)
  app.post("/api/tts", async (req, res) => {
    try {
      const { text, voiceName = "Kore", prompt = "" } = req.body;
      if (!text || typeof text !== "string" || !text.trim()) {
        res.status(400).json({ error: "Text is required for TTS generation." });
        return;
      }

      const ai = getGeminiClient();
      const fullPrompt = prompt
        ? `${prompt} Speak this text clearly and with authentic rhythm: ${text}`
        : `Speak this text clearly and naturally: ${text}`;

      const response = await ai.models.generateContent({
        model: "gemini-3.1-flash-tts-preview",
        contents: [{ parts: [{ text: fullPrompt }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const audioBase64 =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

      if (!audioBase64) {
        res.status(500).json({ error: "No audio data received from TTS service." });
        return;
      }

      res.json({ audioBase64, sampleRate: 24000 });
    } catch (error: any) {
      console.error("TTS API error:", error);
      res.status(500).json({
        error: error?.message || "Failed to generate speech audio.",
      });
    }
  });

  // API Route: Audio File Transcription
  app.post("/api/transcribe-audio", async (req, res) => {
    try {
      const { audioBase64, mimeType = "audio/mp3", sourceLang = "", modelPreference } = req.body;
      if (!audioBase64 || typeof audioBase64 !== "string") {
        res.status(400).json({ error: "Audio base64 data is required." });
        return;
      }

      // Strip potential data URL prefix if present
      let cleanBase64 = audioBase64;
      if (cleanBase64.includes(",")) {
        cleanBase64 = cleanBase64.split(",")[1];
      }
      cleanBase64 = cleanBase64.trim();

      if (!cleanBase64) {
        res.status(400).json({ error: "Invalid audio payload: base64 string is empty." });
        return;
      }

      // Sanitize MIME type for Gemini API compliance
      let cleanMime = (mimeType || "audio/mp3").split(";")[0].trim().toLowerCase();
      if (cleanMime === "audio/x-m4a" || cleanMime === "audio/m4a") cleanMime = "audio/mp4";
      if (cleanMime === "audio/x-wav") cleanMime = "audio/wav";
      if (cleanMime === "audio/mp3" || cleanMime === "audio/mpeg") cleanMime = "audio/mp3";
      if (cleanMime === "audio/x-aac" || cleanMime === "audio/aac") cleanMime = "audio/aac";
      if (cleanMime === "audio/x-flac") cleanMime = "audio/flac";
      if (cleanMime === "audio/x-ogg") cleanMime = "audio/ogg";
      if (cleanMime === "video/webm") cleanMime = "audio/webm";
      if (!cleanMime.startsWith("audio/") && !cleanMime.startsWith("video/")) cleanMime = "audio/mp3";

      const ai = getGeminiClient();
      
      const langHint = sourceLang && sourceLang !== "auto"
        ? `The speaker is speaking ${sourceLang === 'om-ET' ? 'Afaan Oromoo' : sourceLang === 'am-ET' ? 'Amharic' : 'English'}. `
        : "Auto-detect whether the speech is Afaan Oromoo, Amharic, or English. ";

      const prompt =
        `Transcribe all speech in this audio recording verbatim with maximum accuracy. ${langHint}` +
        "\nTranscription rules:" +
        "\n- If Afaan Oromoo: Transcribe strictly in Latin alphabet (standard Qubee Afaan Oromoo, e.g. 'Akkam jirtu', 'Nagaan koo'). Do NOT transcribe in Ge'ez/Amharic script or Asian scripts." +
        "\n- If Amharic: Transcribe strictly in standard Ge'ez Fidel script (e.g. 'ሰላም ጤና ይስጥልኝ')." +
        "\n- If English: Transcribe in standard English." +
        "\n- Add natural punctuation (periods, commas, question marks)." +
        "\n- Return strictly ONLY the transcribed text. Do NOT add preamble, metadata headers, notes, or markdown fences.";

      let transcription = "";
      let modelUsed = "";
      const audioPart = {
        inlineData: {
          mimeType: cleanMime,
          data: cleanBase64,
        },
      };

      // Dynamic model hierarchy with quota awareness:
      // gemini-3.6-flash is the primary high-capacity multimodal model with native audio support.
      // gemini-3.1-flash-lite, gemini-3.8-flash, gemini-3.5-transcribe, and gemini-3.5-flash provide resilient fallbacks.
      const candidateList = [
        "gemini-3.6-flash",
        "gemini-3.1-flash-lite",
        "gemini-3.8-flash",
        "gemini-3.5-transcribe",
        "gemini-3.5-flash",
      ];

      let baseList = candidateList;
      if (modelPreference && candidateList.includes(modelPreference)) {
        baseList = [modelPreference, ...candidateList.filter((m) => m !== modelPreference)];
      }

      // Filter out any models currently marked exhausted (429 rate limit cooldown)
      const availableModels = baseList.filter((m) => !isModelExhausted(m));
      const modelQueue = availableModels.length > 0 ? availableModels : baseList;

      for (const model of modelQueue) {
        try {
          const timeoutMs = 22000;
          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error(`Timeout after ${timeoutMs / 1000}s for model ${model}`)), timeoutMs)
          );

          const generatePromise = ai.models.generateContent({
            model,
            contents: {
              parts: [audioPart, { text: prompt }],
            },
          });

          const response = await Promise.race([generatePromise, timeoutPromise]);
          const text = extractTranscriptionText(response);
          if (text) {
            transcription = text;
            modelUsed = model;
            break;
          }
        } catch (err: any) {
          const errMsg = err?.message || String(err);
          if (err?.status === 429 || /429|quota|RESOURCE_EXHAUSTED/i.test(errMsg)) {
            console.warn(`Model ${model} hit quota limit, pausing for 10m:`, errMsg.slice(0, 100));
            markModelExhausted(model, 10 * 60 * 1000);
          } else {
            console.warn(`Model ${model} transcription attempt failed:`, errMsg.slice(0, 100));
          }
        }
      }

      // If no speech detected or model returned silence/noise indicator
      if (!transcription || /^\[?(silence|silent|tone|no speech|none)\]?$/i.test(transcription.trim())) {
        res.json({
          transcription: "",
          noSpeech: true,
          message: "No audible speech was detected in this audio segment.",
          detectedLanguage: sourceLang || "en-US",
          modelUsed: modelUsed || "gemini-3.6-flash",
        });
        return;
      }

      const detectedLanguage = quickDetectLanguage(transcription);
      res.json({ transcription, detectedLanguage, modelUsed });
    } catch (error: any) {
      console.error("Transcription API error:", error);
      res.status(500).json({
        error: error?.message || "Failed to transcribe audio file.",
      });
    }
  });

  // Vite middleware for development vs static build for production
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`PolyglotScribe server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
