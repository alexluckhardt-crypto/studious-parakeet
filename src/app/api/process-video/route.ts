import { NextRequest } from 'next/server'
import { transcribeVideo, mockTranscript } from '@/services/ai/whisperTranscriber'
import { generateEditPlansFromTranscript, mockEditPlans } from '@/services/ai/transcriptEditPlanner'
import { buildCreatomateRender, submitCreatomateRender, pollCreatomateRender } from '@/services/video/creatomate'
import { MOCK_STYLE_PACKS } from '@/lib/mockData'

export const maxDuration = 300
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const encoder = new TextEncoder()

  const stream = new ReadableStream({
    async start(controller) {
      function send(step: number, message: string, done = false, payload: any = null) {
        try {
          controller.enqueue(encoder.encode(JSON.stringify({ step, message, done, payload }) + '\n'))
        } catch {}
      }

      try {
        const formData = await req.formData()
        const videoUrl = formData.get('videoUrl') as string | null
        const productName = formData.get('productName') as string || 'Product'
        const productNotes = formData.get('productNotes') as string || ''
        const stylePackId = formData.get('stylePackId') as string || 'sp_1'
        const salesIntensity = parseInt(formData.get('salesIntensity') as string || '3')
        const variantKey = (formData.get('variantKey') as string || 'A') as 'A' | 'B' | 'C' | 'D'
        const musicUrl = formData.get('musicUrl') as string || null
        const customMusicUrl = formData.get('customMusicUrl') as string || null

        if (!videoUrl) {
          send(-1, 'No video URL — upload failed. Check Supabase env vars in Vercel.', true)
          controller.close()
          return
        }

        const stylePack = MOCK_STYLE_PACKS.find(s => s.id === stylePackId) || MOCK_STYLE_PACKS[0]
        const openaiKey = process.env.OPENAI_API_KEY
        const anthropicKey = process.env.ANTHROPIC_API_KEY

        // ── Step 1: Transcribe with Whisper ──────────────────────────────────
        send(0, '🎙️ Transcribing audio with Whisper...')
        let transcript

        if (openaiKey) {
          try {
            transcript = await Promise.race([
              transcribeVideo(videoUrl, openaiKey),
              new Promise<never>((_, reject) =>
                setTimeout(() => reject(new Error('TIMEOUT')), 120000)
              ),
            ])
            send(1, `✅ Transcribed ${transcript.segments.length} segments — found ${transcript.segments.filter(s => s.isDemoMoment).length} demo moments to protect`)
          } catch (err: any) {
            const reason = err.message?.includes('TIMEOUT') ? 'timed out' : err.message?.slice(0, 80)
            send(1, `⚠️ Whisper ${reason} — using mock transcript`)
            transcript = mockTranscript(productName)
          }
        } else {
          send(1, '⚠️ No OPENAI_API_KEY — using mock transcript. Add it in Vercel env vars.')
          transcript = mockTranscript(productName)
        }

        // ── Step 1b: Auto-score the hook from first transcript segments ────────
        let hookScore = null
        if (anthropicKey && transcript.segments.length > 0) {
          try {
            // Use first 3 segments (or ~10 seconds) as the hook
            let hookSeconds = 0
            const hookSegs = transcript.segments.filter(s => {
              if (hookSeconds > 10) return false
              hookSeconds = s.end
              return true
            })
            const hookText = hookSegs.map(s => s.text).join(' ').trim()

            const hookRes = await fetch('https://api.anthropic.com/v1/messages', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'x-api-key': anthropicKey, 'anthropic-version': '2023-06-01' },
              body: JSON.stringify({
                model: 'claude-sonnet-4-5',
                max_tokens: 1000,
                messages: [{ role: 'user', content: `You are a TikTok hook expert. Score this opening hook from a product video.

Product: ${productName}
Hook (first ~10 seconds): "${hookText}"

Return ONLY valid JSON:
{
  "score": 7,
  "grade": "B+",
  "verdict": "One punchy verdict sentence",
  "breakdown": {
    "scrollStop": { "score": 7, "label": "Scroll-Stop Power", "note": "specific note" },
    "curiosityGap": { "score": 6, "label": "Curiosity Gap", "note": "specific note" },
    "retentionRisk": { "score": 8, "label": "Retention Pull", "note": "specific note" },
    "authenticity": { "score": 9, "label": "Authenticity", "note": "specific note" }
  },
  "weaknesses": ["specific weakness"],
  "strengths": ["specific strength"],
  "detectedHookText": "${hookText.slice(0, 120)}",
  "hookTimestamp": "0s → ${hookSeconds.toFixed(1)}s",
  "rewrites": [
    { "style": "Bold Claim", "text": "rewrite 1", "why": "why it works" },
    { "style": "Curiosity Gap", "text": "rewrite 2", "why": "why it works" },
    { "style": "Pain Point", "text": "rewrite 3", "why": "why it works" }
  ]
}` }],
              }),
            })
            const hookData = await hookRes.json()
            const raw = hookData.content?.[0]?.text || ''
            hookScore = JSON.parse(raw.replace(/```json|```/g, '').trim())
          } catch {
            // Hook scoring is non-critical — silently skip
          }
        }

        // ── Step 2: Claude generates edit plans from transcript ───────────────
        send(2, '✍️ Claude writing edit plans from transcript...')
        let allVariants

        if (anthropicKey) {
          try {
            allVariants = await generateEditPlansFromTranscript(
              transcript, stylePack, productName, productNotes, salesIntensity
            )
            send(2, `✅ Generated 4 variants — demo segments protected`)
          } catch (err: any) {
            send(2, `⚠️ Claude error — using smart fallback`)
            allVariants = mockEditPlans(transcript, productName)
          }
        } else {
          send(2, '⚠️ No ANTHROPIC_API_KEY — using mock variants')
          allVariants = mockEditPlans(transcript, productName)
        }

        const variant = allVariants[variantKey]

        // ── Step 3: Creatomate render ─────────────────────────────────────────
        let renderResult: { url?: string; error?: string; rendered: boolean } = {
          rendered: false,
          error: 'Add CREATOMATE_API_KEY to Vercel env vars to enable video rendering',
        }

        if (process.env.CREATOMATE_API_KEY) {
          try {
            send(3, '🎬 Creatomate rendering your video...')
            const renderPayload = buildCreatomateRender(
              videoUrl, variant.cuts, variant.captions,
              variant.hookText, variant.ctaText, productName,
              { musicUrl, customMusicUrl }
            )
            const renderId = await submitCreatomateRender(renderPayload)
            const result = await pollCreatomateRender(renderId)
            renderResult = { rendered: result.status === 'succeeded', url: result.url, error: result.error }
          } catch (err: any) {
            renderResult = { rendered: false, error: `Render failed: ${err.message}` }
          }
        } else {
          send(3, '⚠️ Skipping render — no CREATOMATE_API_KEY')
        }

        // ── Done ─────────────────────────────────────────────────────────────
        send(4, '✅ Done!', true, {
          success: true,
          transcript,
          hookScore,
          variants: allVariants,
          selectedVariant: { key: variantKey, ...variant },
          render: renderResult,
        })

      } catch (err: any) {
        send(-1, `Error: ${err.message}`, true)
      } finally {
        try { controller.close() } catch {}
      }
    }
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-cache, no-store',
      'X-Accel-Buffering': 'no',
    },
  })
}
