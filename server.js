import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const base = 'https://openrouter.ai/api/v1'
const regionalHosts = new Set(['openrouter.ai', 'eu.openrouter.ai', 'us.openrouter.ai'])
// A polling URL is trusted only when it comes from the job response and
// matches both an OpenRouter API host and the job's expected path.
function jobOrigin(job) {
  if (!job.polling_url) return
  const url = new URL(job.polling_url)
  if (
    url.protocol === 'https:' &&
    regionalHosts.has(url.host) &&
    url.pathname === '/api/v1/videos/' + job.id
  )
    return url.origin
}
function invalid(message, status = 400) {
  throw Object.assign(new Error(message), { status })
}

async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 32 * 1024 * 1024)
      invalid('Conversation exceeds 32 MB. Start a new chat or use smaller images.', 413)
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks))
  } catch {
    invalid('Invalid JSON')
  }
}

function imagePart(url) {
  if (
    typeof url !== 'string' ||
    !/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/]+=*$/i.test(url)
  )
    invalid('Please attach a PNG, JPEG, WebP or GIF.')
  return { type: 'image_url', image_url: { url } }
}
export function generation({ mode, model, messages, system, imageOnly }) {
  if (
    !['chat', 'image', 'video'].includes(mode) ||
    typeof model !== 'string' ||
    !model ||
    !Array.isArray(messages) ||
    messages.at(-1)?.role !== 'user'
  )
    invalid('Invalid model or conversation')
  if (mode === 'video') {
    const { text, images = [] } = messages.at(-1)
    if (!text?.trim() || images.length > 1)
      invalid('Video requires a prompt and accepts at most one starting image.')
    return [
      '/videos',
      {
        model,
        prompt: text,
        frame_images: images.length
          ? [{ ...imagePart(images[0]), frame_type: 'first_frame' }]
          : undefined,
      },
    ]
  }
  const parts = []
  if (system?.trim()) parts.push({ role: 'system', content: system })
  for (const { role, text, images = [] } of messages) {
    if (!['user', 'assistant'].includes(role) || typeof text !== 'string' || !Array.isArray(images))
      invalid('Invalid chat message')
    if (role === 'user' && images.length) {
      parts.push({
        role,
        content: [...(text ? [{ type: 'text', text }] : []), ...images.map(imagePart)],
      })
    } else if (text) parts.push({ role, content: text })
  }
  return [
    '/chat/completions',
    {
      model,
      messages: parts,
      stream: mode === 'chat',
      modalities: mode === 'image' ? (imageOnly ? ['image'] : ['image', 'text']) : undefined,
    },
  ]
}

export function api(key, request = fetch) {
  const jobs = new Map()
  return async (req, res) => {
    const send = (data, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(data))
    }
    const controller = new AbortController()
    res.on('close', () => controller.abort())
    try {
      const { host, origin } = req.headers
      if (
        !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
        (origin && origin !== 'http://' + host) ||
        req.headers['x-daylight'] !== '1'
      )
        invalid('Local requests only', 403)
      if (req.url === '/config') return send({ configured: Boolean(key) })
      let path,
        body,
        endpoint = base
      const catalog = req.method === 'GET' && ['/models', '/videos/models'].includes(req.url)
      if (catalog) {
        path = req.url === '/models' ? '/models?output_modalities=all' : req.url
      } else if (req.method === 'POST' && req.url === '/generate') {
        ;[path, body] = generation(await readBody(req))
      } else if (req.method === 'GET' && /^\/videos\/[\w-]+(\/content)?$/.test(req.url)) {
        path = req.url
        const region = jobs.get(path.split('/')[2])
        if (region) endpoint = region + '/api/v1'
      } else invalid('Unknown endpoint', 404)
      if (!key && !catalog) invalid('Set OPENROUTER_API_KEY in .env.local and restart Vite.', 503)
      const upstream = await request(endpoint + path, {
        method: req.method,
        headers: {
          ...(key ? { Authorization: 'Bearer ' + key } : {}),
          'Content-Type': 'application/json',
          'X-OpenRouter-Title': 'Daylight',
          ...(path.endsWith('/content') ? { Accept: 'video/mp4' } : {}),
        },
        body: JSON.stringify(body),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(body ? 300000 : 60000)]),
      })
      const type = upstream.headers.get('content-type') || ''
      if (!upstream.ok) {
        const data = await upstream.json().catch(() => ({}))
        const message =
          data.error?.message ||
          data.message ||
          'OpenRouter request failed (' + upstream.status + ')'
        invalid(
          key ? String(message).replaceAll(key, '[redacted]') : String(message),
          upstream.status,
        )
      }
      if (catalog) {
        const { data } = await upstream.json()
        return send(
          data
            .filter((m) => !m.supported_tasks?.length || m.supported_tasks.includes('generate'))
            .map((m) => ({
              id: m.id,
              name: m.name,
              vision: path.startsWith('/videos')
                ? !!m.supported_frame_images?.includes('first_frame')
                : !!m.architecture?.input_modalities?.includes('image'),
              outputs: m.architecture?.output_modalities || ['text'],
            })),
        )
      }
      const video = path.endsWith('/content')
      if (path.startsWith('/videos') && !video) {
        const job = await upstream.json()
        const region = jobOrigin(job)
        if (region) {
          jobs.set(job.id, region)
          if (jobs.size > 256) jobs.delete(jobs.keys().next().value)
        }
        return send({ id: job.id, status: job.status, progress: job.progress, error: job.error })
      }
      res.writeHead(200, {
        'Content-Type': video
          ? 'video/mp4'
          : type.includes('event-stream')
            ? 'text/event-stream'
            : 'application/json',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      })
      await pipeline(Readable.fromWeb(upstream.body), res)
    } catch (e) {
      if (res.headersSent || res.destroyed) return
      send(
        {
          error: e.status
            ? e.message
            : 'Could not reach OpenRouter. Check your network and try again.',
        },
        e.status || 502,
      )
    }
  }
}
