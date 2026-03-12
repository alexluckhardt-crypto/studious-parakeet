// Claude-powered edit planner based on transcript
// Respects demo moments — never cuts during product demonstrations

import type { TranscriptResult, TranscriptSegment } from './whisperTranscriber'
import type { StylePack } from '@/types'

export interface Cut {
  startSeconds: number
  endSeconds: number
  label: string
}

export interface Caption {
  text: string
  startSeconds: number
  endSeconds: number
  style: 'bold_center' | 'bottom_third' | 'top_bar'
  fontSize: number
  color: string
  outlineColor: string
}

export interface EditPlanResult {
  variantName: string
  strategy: string
  hookText: string
  hookType: string
  ctaText: string
  totalDurationSeconds: number
  styleMatchScore: number
  cuts: Cut[]
  captions: Caption[]
}

export interface AllVariants {
  A: EditPlanResult
  B: EditPlanResult
  C: EditPlanResult
  D: EditPlanResult
}

export async function generateEditPlansFromTranscript(
  transcript: TranscriptResult,
  stylePack: StylePack,
  productName: string,
  productNotes: string,
  salesIntensity: number,
): Promise<AllVariants> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) return mockEditPlans(transcript, productName)

  // Format transcript for Claude — mark demo moments clearly
  const formattedTranscript = transcript.segments.map((seg, i) =>
    `[${seg.start.toFixed(1)}s → ${seg.end.toFixed(1)}s]${seg.isDemoMoment ? ' 🔒DEMO - DO NOT CUT' : ''}: "${seg.text}"`
  ).join('\n')

  const demoSegments = transcript.segments.filter(s => s.isDemoMoment)
  const nonDemoSegments = transcript.segments.filter(s => !s.isDemoMoment)

  const prompt = `You are an expert TikTok Shop video editor. You have a transcript of raw footage with exact timestamps.

PRODUCT: ${productName}
${productNotes ? `PRODUCT NOTES: ${productNotes}` : ''}
SALES INTENSITY: ${salesIntensity}/5
STYLE PACK: ${stylePack.name}
TOTAL VIDEO DURATION: ${transcript.duration.toFixed(1)}s

TRANSCRIPT WITH TIMESTAMPS:
${formattedTranscript}

CRITICAL RULE: Any segment marked "🔒DEMO - DO NOT CUT" must be kept COMPLETELY INTACT. 
Never split a demo segment — keep the full start→end range. Product demonstrations must never be interrupted.

Demo segments that MUST be preserved whole:
${demoSegments.map(s => `- [${s.start.toFixed(1)}s → ${s.end.toFixed(1)}s]: "${s.text}"`).join('\n') || 'None detected'}

Non-demo segments available for cutting/trimming:
${nonDemoSegments.map(s => `- [${s.start.toFixed(1)}s → ${s.end.toFixed(1)}s]: "${s.text}"`).join('\n')}

Create 4 TikTok edit variants. Each variant should:
- Be 20-40 seconds total
- Start with a strong hook (from the actual transcript text)
- Include ALL demo segments uncut
- End with a clear CTA
- Use different hook strategies and pacing

IMPORTANT: All cut timestamps must come directly from the transcript above. Never invent timestamps.

Return ONLY this JSON structure:
{
  "A": {
    "variantName": "Max Conversion",
    "strategy": "strategy description",
    "hookText": "exact text from transcript for opening caption",
    "hookType": "Bold Claim|Pain Point|Curiosity|Testimonial",
    "ctaText": "exact CTA caption text",
    "totalDurationSeconds": 28,
    "styleMatchScore": 92,
    "cuts": [
      { "startSeconds": 0.0, "endSeconds": 4.5, "label": "hook_intro" },
      { "startSeconds": 7.2, "endSeconds": 14.5, "label": "demo_PROTECTED" },
      { "startSeconds": 25.0, "endSeconds": 28.5, "label": "cta" }
    ],
    "captions": [
      { "text": "CAPTION TEXT", "startSeconds": 0.0, "endSeconds": 3.0, "style": "bold_center", "fontSize": 64, "color": "#FFFFFF", "outlineColor": "#000000" }
    ]
  },
  "B": { ... same structure ... },
  "C": { ... same structure ... },
  "D": { ... same structure ... }
}`

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-opus-4-5',
        max_tokens: 4000,
        messages: [{ role: 'user', content: prompt }],
      }),
    })

    if (!response.ok) throw new Error(`Claude API failed: ${response.status}`)

    const data = await response.json()
    const raw = data.content?.[0]?.text || ''
    const jsonMatch = raw.match(/\{[\s\S]*\}/)
    if (!jsonMatch) throw new Error('No JSON in response')

    const result = JSON.parse(jsonMatch[0]) as AllVariants

    // Safety check: ensure no demo segments were split
    for (const key of ['A', 'B', 'C', 'D'] as const) {
      result[key].cuts = enforceProtectedSegments(result[key].cuts, demoSegments)
    }

    return result
  } catch (err) {
    console.error('Claude transcript planner error:', err)
    return mockEditPlans(transcript, productName)
  }
}

// Ensures demo segments are never partially cut
function enforceProtectedSegments(cuts: Cut[], demoSegments: TranscriptSegment[]): Cut[] {
  for (const demo of demoSegments) {
    // Find if any cut overlaps with this demo segment
    const overlapping = cuts.find(c =>
      (c.startSeconds < demo.end && c.endSeconds > demo.start)
    )
    if (overlapping) {
      // Expand the cut to fully contain the demo segment
      overlapping.startSeconds = Math.min(overlapping.startSeconds, demo.start)
      overlapping.endSeconds = Math.max(overlapping.endSeconds, demo.end)
      overlapping.label = overlapping.label.includes('demo') ? overlapping.label : `${overlapping.label}_demo`
    } else {
      // Add the demo segment as its own protected cut
      cuts.push({ startSeconds: demo.start, endSeconds: demo.end, label: 'demo_PROTECTED' })
    }
  }
  // Sort cuts by start time
  return cuts.sort((a, b) => a.startSeconds - b.startSeconds)
}

export function mockEditPlans(transcript: TranscriptResult, productName: string): AllVariants {
  const segs = transcript.segments
  const demoSegs = segs.filter(s => s.isDemoMoment)
  const firstSeg = segs[0] || { start: 0, end: 4, text: '' }
  const lastSeg = segs[segs.length - 1] || { start: 30, end: 34, text: '' }
  const mainDemo = demoSegs[0] || segs[Math.floor(segs.length / 2)] || { start: 10, end: 18, text: '' }

  const demoCuts: Cut[] = demoSegs.map(s => ({
    startSeconds: s.start, endSeconds: s.end, label: 'demo_PROTECTED'
  }))

  return {
    A: {
      variantName: 'Max Conversion',
      strategy: 'Lead with strongest statement, show full demo, close hard.',
      hookText: firstSeg.text.slice(0, 50) || `${productName} changed everything`,
      hookType: 'Bold Claim',
      ctaText: 'Link in bio ⬆️ before it sells out',
      totalDurationSeconds: Math.min(30, transcript.duration),
      styleMatchScore: 92,
      cuts: [
        { startSeconds: firstSeg.start, endSeconds: firstSeg.end, label: 'hook' },
        ...demoCuts,
        { startSeconds: lastSeg.start, endSeconds: lastSeg.end, label: 'cta' },
      ],
      captions: [
        { text: `${productName.toUpperCase()} ACTUALLY WORKS`, startSeconds: 0, endSeconds: 3, style: 'bold_center', fontSize: 64, color: '#FFFFFF', outlineColor: '#000000' },
        { text: 'Link in bio ⬆️', startSeconds: Math.max(0, lastSeg.start - firstSeg.start - 4), endSeconds: Math.max(4, lastSeg.end - firstSeg.start), style: 'bottom_third', fontSize: 48, color: '#FFFF00', outlineColor: '#000000' },
      ],
    },
    B: {
      variantName: 'Authentic UGC',
      strategy: 'Real talk opener, full demo, soft close.',
      hookText: 'I was SO skeptical about this...',
      hookType: 'Pain Point',
      ctaText: 'Try it yourself — link in bio',
      totalDurationSeconds: Math.min(35, transcript.duration),
      styleMatchScore: 87,
      cuts: [
        { startSeconds: firstSeg.start, endSeconds: Math.min(firstSeg.end + 3, mainDemo.start), label: 'intro' },
        ...demoCuts,
        { startSeconds: lastSeg.start, endSeconds: lastSeg.end, label: 'soft_cta' },
      ],
      captions: [
        { text: 'I was SO skeptical...', startSeconds: 0, endSeconds: 3, style: 'bottom_third', fontSize: 46, color: '#FFFFFF', outlineColor: '#000000' },
        { text: 'link in bio if you want to try', startSeconds: Math.max(0, lastSeg.start - firstSeg.start - 3), endSeconds: Math.max(3, lastSeg.end - firstSeg.start), style: 'bottom_third', fontSize: 40, color: '#FFFFFF', outlineColor: '#000000' },
      ],
    },
    C: {
      variantName: 'Fast Hook',
      strategy: 'Pattern interrupt, rapid demo, urgent CTA.',
      hookText: 'Wait — it does WHAT??',
      hookType: 'Curiosity',
      ctaText: '⚡ Link in bio NOW',
      totalDurationSeconds: Math.min(25, transcript.duration),
      styleMatchScore: 90,
      cuts: [
        { startSeconds: firstSeg.start, endSeconds: firstSeg.end, label: 'flash_hook' },
        ...demoCuts,
        { startSeconds: lastSeg.start, endSeconds: lastSeg.end, label: 'fast_cta' },
      ],
      captions: [
        { text: 'Wait — it does WHAT?? 👀', startSeconds: 0, endSeconds: 2, style: 'bold_center', fontSize: 60, color: '#FFFFFF', outlineColor: '#000000' },
        { text: '⚡ LINK IN BIO NOW ⚡', startSeconds: Math.max(0, lastSeg.start - firstSeg.start - 2), endSeconds: Math.max(2, lastSeg.end - firstSeg.start), style: 'bold_center', fontSize: 60, color: '#FFFF00', outlineColor: '#000000' },
      ],
    },
    D: {
      variantName: 'Trust Builder',
      strategy: 'Full story, earn the CTA, feels genuine.',
      hookText: 'Honest review after 3 weeks...',
      hookType: 'Testimonial',
      ctaText: 'Find it in my bio — worth every penny',
      totalDurationSeconds: Math.min(38, transcript.duration),
      styleMatchScore: 83,
      cuts: [
        { startSeconds: firstSeg.start, endSeconds: Math.min(firstSeg.end + 5, mainDemo.start), label: 'story_setup' },
        ...demoCuts,
        { startSeconds: lastSeg.start, endSeconds: lastSeg.end, label: 'trust_cta' },
      ],
      captions: [
        { text: 'Honest review after 3 weeks', startSeconds: 0, endSeconds: 3.5, style: 'bottom_third', fontSize: 42, color: '#FFFFFF', outlineColor: '#000000' },
        { text: `${productName}`, startSeconds: 3.5, endSeconds: 6, style: 'bottom_third', fontSize: 52, color: '#AADDFF', outlineColor: '#000000' },
        { text: 'worth every penny 💙', startSeconds: Math.max(0, lastSeg.start - firstSeg.start - 3), endSeconds: Math.max(3, lastSeg.end - firstSeg.start), style: 'bottom_third', fontSize: 44, color: '#FFFFFF', outlineColor: '#000000' },
      ],
    },
  }
}
