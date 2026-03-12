// Creatomate render service — professional TikTok output
const CREATOMATE_API = 'https://api.creatomate.com/v1'

// Royalty-free music library (Creatomate-hosted or public domain)
export const MUSIC_LIBRARY = [
  { id: 'none', label: 'No music — keep original audio', url: null },
  { id: 'hype1', label: 'High Energy Drop', url: 'https://cdn.creatomate.com/demo/music/energetic.mp3' },
  { id: 'chill1', label: 'Smooth Chill', url: 'https://cdn.creatomate.com/demo/music/chill.mp3' },
  { id: 'upbeat1', label: 'Upbeat Pop', url: 'https://cdn.creatomate.com/demo/music/upbeat.mp3' },
  { id: 'trust1', label: 'Warm & Trustworthy', url: 'https://cdn.creatomate.com/demo/music/warm.mp3' },
  { id: 'custom', label: 'Upload my own music', url: null },
]

export interface CreatomateRenderResult {
  renderId: string
  status: 'planned' | 'waiting' | 'transcoding' | 'succeeded' | 'failed'
  url?: string
  error?: string
}

export function buildCreatomateRender(
  videoUrl: string,
  cuts: Array<{ startSeconds: number; endSeconds: number; label: string }>,
  captions: Array<{ text: string; startSeconds: number; endSeconds: number; style: string; fontSize: number; color: string; outlineColor: string }>,
  hookText: string,
  ctaText: string,
  productName: string,
  editOptions: Record<string, any> = {}
) {
  const musicUrl = editOptions.musicUrl || null
  const customMusicUrl = editOptions.customMusicUrl || null
  const activeMusicUrl = customMusicUrl || musicUrl
  const musicVolume = editOptions.musicVolume || 0.15 // Low by default — voice stays dominant
  const voiceVolume = editOptions.voiceVolume || 1.0

  let currentTime = 0
  const elements: any[] = []

  // ── Video clips ──────────────────────────────────────────────────────────
  cuts.forEach((cut, i) => {
    const duration = Math.max(0.3, parseFloat((cut.endSeconds - cut.startSeconds).toFixed(2)))
    const isDemo = cut.label.includes('demo') || cut.label.includes('PROTECTED')
    const isHook = cut.label.includes('hook') || cut.label.includes('intro')
    const isCTA = cut.label.includes('cta')
    const isFirst = i === 0
    const isLast = i === cuts.length - 1

    const clip: any = {
      id: `clip_${i}`,
      type: 'video',
      track: 1,
      time: parseFloat(currentTime.toFixed(2)),
      duration,
      source: videoUrl,
      trim_start: parseFloat(cut.startSeconds.toFixed(2)),
      trim_duration: duration,
      volume: voiceVolume,
    }

    // Smart transitions — professionals never use the same cut everywhere
    const animations: any[] = []

    if (isFirst) {
      // Fade in on first clip
      animations.push({ time: 'start', duration: 0.2, transition: true, easing: 'linear', type: 'fade' })
    }

    if (isDemo) {
      // Demo clips: NO zoom, NO shake — let the product breathe
      // Subtle brightness boost to make product pop
      clip.color_overlay = 'rgba(0,0,0,0)'
    } else if (isHook) {
      // Hook: slight punch-in zoom for energy
      animations.push({
        time: 'start', duration, easing: 'linear',
        type: 'scale', x_scale: '103%', y_scale: '103%', fade: false
      })
    }

    if (isLast) {
      // Fade out on last clip
      animations.push({ time: 'end', duration: 0.3, transition: true, easing: 'linear', type: 'fade' })
    }

    if (animations.length > 0) clip.animations = animations
    elements.push(clip)
    currentTime = parseFloat((currentTime + duration).toFixed(2))
  })

  const totalDuration = currentTime

  // ── Background music ─────────────────────────────────────────────────────
  if (activeMusicUrl) {
    elements.push({
      id: 'background_music',
      type: 'audio',
      track: 3,
      time: 0,
      duration: totalDuration,
      source: activeMusicUrl,
      volume: musicVolume,
      // Fade music in/out for professionalism
      animations: [
        { time: 'start', duration: 0.5, easing: 'linear', type: 'fade', fade: false },
        { time: 'end', duration: 1.0, easing: 'linear', type: 'fade', fade: true },
      ],
    })
  }

  // ── Captions — word-for-word from transcript ──────────────────────────────
  if (editOptions.addCaptions !== false) {
    captions.forEach((cap, i) => {
      const duration = Math.max(0.5, parseFloat((cap.endSeconds - cap.startSeconds).toFixed(2)))
      const isCenter = cap.style === 'bold_center' || cap.style === 'kinetic'
      const isTop = cap.style === 'top_bar'
      const yPos = isTop ? '10%' : isCenter ? '50%' : '80%'
      const isCTA = cap.text.toLowerCase().includes('link') || cap.text.toLowerCase().includes('bio')

      elements.push({
        id: `caption_${i}`,
        type: 'text',
        track: 2,
        time: parseFloat(cap.startSeconds.toFixed(2)),
        duration,
        text: cap.text,
        // TikTok native font feel
        font_family: isCenter ? 'Montserrat' : 'Open Sans',
        font_weight: '800',
        font_size: `${Math.min(cap.fontSize || 52, 72) * 0.042}vmin`,
        fill_color: isCTA ? '#FFFF00' : (cap.color || '#FFFFFF'),
        stroke_color: cap.outlineColor || '#000000',
        stroke_width: '1.8vmin',
        // Word-wrap for longer captions
        width: '86%',
        x_alignment: '50%',
        y_alignment: yPos,
        // Shadow for legibility on any background
        shadow_color: 'rgba(0,0,0,0.8)',
        shadow_blur: '4px',
        shadow_x: '2px',
        shadow_y: '2px',
        // Snappy pop-in animation (feels human, not robotic)
        animations: [
          {
            time: 'start',
            duration: 0.12,
            easing: 'back-out(2)',
            type: 'scale',
            x_scale: '0%',
            y_scale: '0%',
            fade: true,
          },
          {
            time: 'end',
            duration: 0.08,
            easing: 'linear',
            type: 'fade',
            fade: false,
          },
        ],
      })
    })
  }

  return {
    source: {
      output_format: 'mp4',
      frame_rate: 30,
      width: 1080,
      height: 1920,
      // Slight color grade — makes footage look more polished
      color_filter: editOptions.colorFilter || 'none',
      elements,
    }
  }
}

export async function submitCreatomateRender(renderPayload: object): Promise<string> {
  const apiKey = process.env.CREATOMATE_API_KEY
  if (!apiKey) throw new Error('CREATOMATE_API_KEY not configured')

  const res = await fetch(`${CREATOMATE_API}/renders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
    body: JSON.stringify(renderPayload),
  })

  if (!res.ok) {
    const err = await res.text()
    throw new Error(`Creatomate render failed (${res.status}): ${err.slice(0, 300)}`)
  }

  const data = await res.json()
  const renderId = Array.isArray(data) ? data[0]?.id : data?.id
  if (!renderId) throw new Error('No render ID returned from Creatomate')
  return renderId
}

export async function pollCreatomateRender(renderId: string, maxWaitMs = 240000): Promise<CreatomateRenderResult> {
  const apiKey = process.env.CREATOMATE_API_KEY
  if (!apiKey) throw new Error('CREATOMATE_API_KEY not configured')

  const start = Date.now()
  while (Date.now() - start < maxWaitMs) {
    const res = await fetch(`${CREATOMATE_API}/renders/${renderId}`, {
      headers: { 'Authorization': `Bearer ${apiKey}` },
    })
    if (!res.ok) throw new Error(`Creatomate poll failed: ${res.status}`)

    const data = await res.json()
    if (data.status === 'succeeded') return { renderId, status: 'succeeded', url: data.url }
    if (data.status === 'failed') return { renderId, status: 'failed', error: data.error_message || 'Render failed' }

    await new Promise(r => setTimeout(r, 4000))
  }
  return {
    renderId,
    status: 'failed',
    error: `Render timed out. Check Creatomate dashboard — render ID: ${renderId}`
  }
}

export async function getPublicVideoUrl(videoBuffer: Buffer, fileName: string, mimeType = 'video/mp4'): Promise<string> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY

  if (supabaseUrl && supabaseKey && supabaseUrl.startsWith('https://')) {
    try {
      const path = `uploads/${Date.now()}_${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`
      const uploadRes = await fetch(`${supabaseUrl}/storage/v1/object/raw-footage/${path}`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${supabaseKey}`, 'Content-Type': mimeType, 'x-upsert': 'true' },
        body: new Uint8Array(videoBuffer),
      })
      if (uploadRes.ok) return `${supabaseUrl}/storage/v1/object/public/raw-footage/${path}`
    } catch {}
  }

  const apiKey = process.env.CREATOMATE_API_KEY
  if (apiKey) {
    const formData = new FormData()
    const blob = new Blob([new Uint8Array(videoBuffer)], { type: mimeType })
    formData.append('file', blob, fileName)
    const res = await fetch(`${CREATOMATE_API}/assets`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${apiKey}` },
      body: formData,
    })
    if (res.ok) {
      const data = await res.json()
      if (data.url || data.source_url) return data.url || data.source_url
    }
  }
  throw new Error('Could not upload video to storage')
}
