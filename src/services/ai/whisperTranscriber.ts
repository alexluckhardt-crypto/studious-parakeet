// Whisper transcription service
// Downloads video from Supabase, extracts audio, transcribes with OpenAI Whisper

export interface TranscriptWord {
  word: string
  start: number  // seconds
  end: number    // seconds
}

export interface TranscriptSegment {
  text: string
  start: number
  end: number
  words: TranscriptWord[]
  isDemoMoment: boolean  // true = contains product demo, NEVER cut here
}

export interface TranscriptResult {
  fullText: string
  segments: TranscriptSegment[]
  duration: number
  language: string
}

// Demo keywords — if a segment contains these, it's a product demonstration
const DEMO_KEYWORDS = [
  'look', 'see', 'watch', 'here', 'this', 'feel', 'smooth', 'works', 'doing',
  'applying', 'apply', 'using', 'use', 'show', 'showing', 'notice', 'can tell',
  'right here', 'like this', 'texture', 'consistency', 'formula', 'actually',
  'literally', 'demonstration', 'demo', 'try', 'testing', 'see how', 'look how',
  'check', 'results', 'difference', 'before', 'after', 'transform',
]

function isDemoSegment(text: string): boolean {
  const lower = text.toLowerCase()
  return DEMO_KEYWORDS.some(kw => lower.includes(kw))
}

export async function transcribeVideo(
  videoUrl: string,
  openaiKey: string
): Promise<TranscriptResult> {
  // Fetch the video
  const videoRes = await fetch(videoUrl)
  if (!videoRes.ok) throw new Error(`Cannot fetch video (${videoRes.status})`)

  const videoBuffer = await videoRes.arrayBuffer()
  const videoBytes = new Uint8Array(videoBuffer)

  if (videoBytes.length < 1000) throw new Error('Video file too small')

  // Detect file type from URL
  const isMovFile = videoUrl.toLowerCase().includes('.mov')
  const mimeType = isMovFile ? 'video/quicktime' : 'video/mp4'
  const fileName = isMovFile ? 'audio.mov' : 'audio.mp4'

  // Send directly to Whisper — it handles video files natively
  const formData = new FormData()
  const blob = new Blob([videoBytes], { type: mimeType })
  formData.append('file', blob, fileName)
  formData.append('model', 'whisper-1')
  formData.append('response_format', 'verbose_json')
  formData.append('timestamp_granularities[]', 'segment')
  formData.append('timestamp_granularities[]', 'word')

  const whisperRes = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${openaiKey}` },
    body: formData,
  })

  if (!whisperRes.ok) {
    const errText = await whisperRes.text()
    throw new Error(`Whisper API failed (${whisperRes.status}): ${errText.slice(0, 200)}`)
  }

  const data = await whisperRes.json()

  const segments: TranscriptSegment[] = (data.segments || []).map((seg: any) => ({
    text: seg.text?.trim() || '',
    start: seg.start || 0,
    end: seg.end || 0,
    words: (seg.words || []).map((w: any) => ({
      word: w.word?.trim() || '',
      start: w.start || 0,
      end: w.end || 0,
    })),
    isDemoMoment: isDemoSegment(seg.text || ''),
  }))

  return {
    fullText: data.text || '',
    segments,
    duration: segments.length > 0 ? segments[segments.length - 1].end : 0,
    language: data.language || 'en',
  }
}

export function mockTranscript(productName: string): TranscriptResult {
  return {
    fullText: `Okay so I have been using ${productName} for about three weeks now and I genuinely cannot believe the results. Look at this - you can see right here how smooth and even it looks. This is the actual product being applied. I was super skeptical at first but honestly it works so well. The texture is amazing and feel how smooth this is. I am literally obsessed. If you want to try it the link is in my bio.`,
    duration: 38,
    language: 'en',
    segments: [
      { text: `Okay so I have been using ${productName} for about three weeks now`, start: 0, end: 4.5, words: [], isDemoMoment: false },
      { text: 'and I genuinely cannot believe the results.', start: 4.5, end: 7.2, words: [], isDemoMoment: false },
      { text: 'Look at this - you can see right here how smooth and even it looks.', start: 7.2, end: 11.8, words: [], isDemoMoment: true },
      { text: 'This is the actual product being applied.', start: 11.8, end: 14.5, words: [], isDemoMoment: true },
      { text: 'I was super skeptical at first but honestly it works so well.', start: 14.5, end: 18.9, words: [], isDemoMoment: false },
      { text: 'The texture is amazing and feel how smooth this is.', start: 18.9, end: 23.1, words: [], isDemoMoment: true },
      { text: 'I am literally obsessed.', start: 23.1, end: 25.0, words: [], isDemoMoment: false },
      { text: 'If you want to try it the link is in my bio.', start: 25.0, end: 28.5, words: [], isDemoMoment: false },
    ],
  }
}
