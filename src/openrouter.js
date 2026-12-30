export const defaults = {
  chat: [
    ['openai/gpt-4o', 'GPT-4o'],
    ['openai/gpt-4o-mini', 'GPT-4o mini'],
    ['google/gemini-2.5-flash', 'Gemini 2.5 Flash'],
    ['anthropic/claude-sonnet-4.5', 'Claude Sonnet 4.5'],
    ['openai/gpt-5-mini', 'GPT-5 mini'],
  ],
  image: [
    ['google/gemini-2.5-flash-image', 'Gemini 2.5 Flash Image'],
    ['google/gemini-3-pro-image-preview', 'Gemini 3 Pro Image'],
    ['openai/gpt-5-image', 'GPT-5 Image'],
  ],
  video: [
    ['google/veo-3.1', 'Veo 3.1'],
    ['google/veo-3.1-fast', 'Veo 3.1 Fast'],
  ],
}
export const fallback = Object.fromEntries(
  Object.entries(defaults).map(([mode, list]) => [
    mode,
    list.map(([id, name]) => ({ id, name, vision: true })),
  ]),
)

export function modelsFor(mode, data) {
  if (!data?.length) return fallback[mode]
  const ids = defaults[mode].map(([id]) => id)
  const rank = (m) => (ids.includes(m.id) ? ids.indexOf(m.id) : ids.length)
  const list = data
    .filter((m) => mode === 'video' || m.outputs.includes(mode === 'chat' ? 'text' : 'image'))
    .map((m) => ({
      ...m,
      name: (m.name || m.id).replace(/^[^:]+: /, ''),
      imageOnly: !m.outputs.includes('text'),
    }))
  return list.length ? list.sort((a, b) => rank(a) - rank(b)) : fallback[mode]
}

export async function api(path, options) {
  const response = await fetch('/api/' + path, {
    ...options,
    headers: { 'X-Daylight': '1', 'Content-Type': 'application/json' },
  })
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new Error(data.error || 'Request failed. Check your connection.')
  }
  return response
}

export async function streamText(body, update) {
  let text = '',
    buffer = ''
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    const lines = buffer.split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (payload === '[DONE]') return text
      if (!payload) continue
      const event = JSON.parse(payload)
      const choice = event.choices?.[0]
      const error = event.error || choice?.error
      if (error) throw new Error(error.message || 'Generation failed.')
      if (choice?.delta?.content) {
        text += choice.delta.content
        update(text)
      }
    }
  }
  throw new Error('The response stream ended unexpectedly.')
}

function wait(signal) {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve()
    }, 4000)
    signal.addEventListener('abort', stop, { once: true })
    if (signal.aborted) stop()
  })
}
export async function generate({ mode, model, messages, system }, signal, update) {
  const context = mode === 'video' ? messages.slice(-1) : messages
  const response = await api('generate', {
    method: 'POST',
    signal,
    body: JSON.stringify({
      mode,
      model: model.id,
      imageOnly: model.imageOnly,
      system,
      messages: context
        .map(({ role, text, images }) => ({
          role,
          text,
          images: role === 'user' && model.vision ? images : undefined,
        }))
        .filter((m) => m.text || m.images?.length),
    }),
  })
  if (mode === 'video') {
    let job = await response.json()
    if (!job.id) throw new Error(job.error?.message || 'Missing video job ID.')
    const path = 'videos/' + encodeURIComponent(job.id)
    while (job.status !== 'completed') {
      if (job.error || ['failed', 'cancelled', 'expired'].includes(job.status))
        throw new Error(job.error?.message || job.error || 'Video ' + job.status)
      update(
        '',
        job.status === 'pending'
          ? 'Video queued…'
          : Number.isFinite(job.progress)
            ? 'Generating video · ' + Math.round(job.progress) + '%'
            : 'Generating video…',
      )
      await wait(signal)
      job = await (await api(path, { signal })).json()
    }
    update('', 'Downloading video…')
    return { text: '', video: await (await api(path + '/content', { signal })).blob() }
  }
  let text = '',
    images = []
  if (response.headers.get('content-type')?.includes('event-stream')) {
    text = await streamText(response.body, update)
  } else {
    const data = await response.json()
    const choice = data.choices?.[0]
    const error = data.error || choice?.error
    if (error) throw new Error(error.message)
    const message = choice?.message
    text = message?.content || message?.refusal || ''
    images = (message?.images || [])
      .map((i) => i.image_url?.url)
      .filter((url) => /^data:image\/(png|jpeg|webp|gif);base64,/i.test(url))
  }
  if (!text && !images.length)
    throw new Error('The model returned no content. Try another model or prompt.')
  return { text, images }
}
