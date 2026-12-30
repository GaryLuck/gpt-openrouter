import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { api, generation } from '../server.js'
import { modelsFor, streamText } from '../src/openrouter.js'

const image = 'data:image/png;base64,AA=='
const input = {
  mode: 'chat',
  model: 'test/model',
  messages: [{ role: 'user', text: 'Describe', images: [image] }],
}
const part = { type: 'image_url', image_url: { url: image } }

test('chat streams text and sends instructions, conversation and inline image', () => {
  const [path, body] = generation({ ...input, system: 'Be brief' })
  assert.equal(path, '/chat/completions')
  assert.equal(body.stream, true)
  assert.deepEqual(body.messages, [
    { role: 'system', content: 'Be brief' },
    { role: 'user', content: [{ type: 'text', text: 'Describe' }, part] },
  ])
})
test('image requests declare only supported outputs and accept image-only prompts', () => {
  const [, body] = generation({
    ...input,
    mode: 'image',
    messages: [{ role: 'user', text: '', images: [image] }],
    imageOnly: true,
  })
  assert.deepEqual(body.messages[0].content, [part])
  assert.deepEqual(body.modalities, ['image'])
  assert.equal(body.stream, false)
  assert.deepEqual(generation({ ...input, mode: 'image' })[1].modalities, ['image', 'text'])
})
test('video uses the latest prompt and a single initial frame', () => {
  const [path, body] = generation({ ...input, mode: 'video' })
  assert.equal(path, '/videos')
  assert.deepEqual(body, {
    model: input.model,
    prompt: 'Describe',
    frame_images: [{ ...part, frame_type: 'first_frame' }],
  })
  assert.throws(
    () =>
      generation({
        ...input,
        mode: 'video',
        messages: [{ role: 'user', text: 'clip', images: [image, image] }],
      }),
    /at most one/,
  )
})
test('rejects external references and invalid prompts', () => {
  assert.throws(
    () =>
      generation({
        ...input,
        messages: [{ role: 'user', text: '', images: ['https://example.com/'] }],
      }),
    /attach/,
  )
  assert.throws(() => generation({ ...input, messages: [] }), /Invalid/)
})
test('catalog filters on output modality and preserves vision metadata', () => {
  const data = [
    { id: 'a', name: 'A', outputs: ['text'], vision: true },
    { id: 'b', name: 'B', outputs: ['image'] },
  ]
  assert.deepEqual(
    modelsFor('image', data).map((m) => m.id),
    ['b'],
  )
  assert.equal(modelsFor('image', data)[0].imageOnly, true)
  assert.equal(modelsFor('chat', data)[0].vision, true)
})
test('stream decoder handles fragmented UTF-8, comments and completion', async () => {
  const bytes = new TextEncoder().encode(
    ': ping\n\ndata: {"choices":[{"delta":{"content":"Hi ☀"}}]}\r\n\r\ndata: [DONE]\n\n',
  )
  const stream = new ReadableStream({
    start(c) {
      for (const b of bytes) c.enqueue(Uint8Array.of(b))
      c.close()
    },
  })
  const progress = []
  assert.equal(await streamText(stream, (t) => progress.push(t)), 'Hi ☀')
  assert.deepEqual(progress, ['Hi ☀'])
  await assert.rejects(
    streamText(new Response('data: {"error":{"message":"quota"}}\n').body, () => {}),
    /quota/,
  )
})

async function local(t, key, request) {
  const server = createServer(api(key, request)).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const root = 'http://127.0.0.1:' + server.address().port
  return (path, options = {}) => fetch(root + path, { headers: { 'X-Daylight': '1' }, ...options })
}
const submit = { method: 'POST', body: JSON.stringify(input) }
test('requires same-origin local client and never sends a missing credential', async (t) => {
  const call = await local(t, '', () => assert.fail('Unexpected upstream request'))
  assert.deepEqual(await (await call('/config')).json(), { configured: false })
  assert.equal((await call('/generate', submit)).status, 503)
  assert.equal((await call('/config', { headers: {} })).status, 403)
  assert.equal(
    (await call('/config', { headers: { Origin: 'https://example.org', 'X-Daylight': '1' } }))
      .status,
    403,
  )
})
test('restricts destinations and propagates useful upstream errors without keys', async (t) => {
  const call = await local(t, 'fixture-key', (url, options) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions')
    assert.equal(options.headers.Authorization, 'Bearer fixture-key')
    return Response.json({ error: { message: 'Invalid fixture-key' } }, { status: 401 })
  })
  assert.deepEqual(await (await call('/config')).json(), { configured: true })
  assert.equal((await call('/other')).status, 404)
  const res = await call('/generate', submit)
  assert.equal(res.status, 401)
  assert.deepEqual(await res.json(), { error: 'Invalid [redacted]' })
})
test('video job polling follows trusted regions and streams authenticated video bytes', async (t) => {
  const calls = []
  const call = await local(t, 'fixture', (url) => {
    calls.push(url)
    if (url.endsWith('/content')) return new Response('clip')
    return Response.json({
      id: 'gen-vid-1',
      status: 'pending',
      polling_url: 'https://eu.openrouter.ai/api/v1/videos/gen-vid-1',
      urls: ['private'],
    })
  })
  const job = await call('/generate', {
    method: 'POST',
    body: JSON.stringify({ ...input, mode: 'video' }),
  })
  assert.deepEqual(await job.json(), { id: 'gen-vid-1', status: 'pending' })
  await call('/videos/gen-vid-1')
  const res = await call('/videos/gen-vid-1/content')
  assert.equal(res.headers.get('content-type'), 'video/mp4')
  assert.equal(await res.text(), 'clip')
  assert.deepEqual(calls, [
    'https://openrouter.ai/api/v1/videos',
    'https://eu.openrouter.ai/api/v1/videos/gen-vid-1',
    'https://eu.openrouter.ai/api/v1/videos/gen-vid-1/content',
  ])
})
