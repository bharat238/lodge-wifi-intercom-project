import { GoogleGenAI, ThinkingLevel } from '@google/genai';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'Gemini API key is not configured. Add GEMINI_API_KEY in Settings > Secrets when online.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function generateLowLatencyDraft(params: {
  guestName: string;
  roomNumber: string;
  context: string;
}): Promise<string> {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-3.5-flash-lite',
    contents: `Draft a warm, concise front-desk message (under 65 words, no emojis, plain calm hospitality tone) for guest ${params.guestName} in Room ${params.roomNumber} at Magvig Lodge, Kumta. Context: ${params.context}`,
    config: {
      systemInstruction:
        'You are the front-desk hospitality assistant for Magvig Lodge in Kumta, Karnataka. Write brief, courteous, practical responses with zero filler.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
    },
  });
  return (response.text ?? '').trim();
}

export async function generateHighThinkingAnalysis(params: {
  question: string;
  operationalSnapshot: string;
}): Promise<string> {
  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Operational snapshot:\n${params.operationalSnapshot}\n\nReception/Admin query: ${params.question}`,
    config: {
      systemInstruction:
        'You are an operations analyst for Magvig Lodge, Kumta. Analyze room checkouts, pending MikroTik Wi-Fi revocations, active guest requests, and missed intercom calls. Provide structured, actionable next steps in concise plain text.',
      thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
    },
  });
  return (response.text ?? '').trim();
}
