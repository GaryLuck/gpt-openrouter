import React, { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { get, set, del, keys, createStore } from 'idb-keyval'
import {
  PanelLeft,
  SquarePen,
  Settings as Gear,
  Plus,
  ChevronDown,
  ArrowUp,
  X,
  Square,
  LoaderCircle,
} from 'lucide-react'
import { api, generate, modelsFor } from './openrouter.js'
import {
  Sunrise,
  IconButton,
  Symbol,
  modes,
  Modal,
  ModelList,
  Settings,
  History,
  Message,
  Lightbox,
} from './components.jsx'
import './style.css'

const store = createStore('daylight', 'conversations')
const settingsKey = 'daylight-preferences'
const initial = JSON.parse(localStorage.getItem(settingsKey) || '{}')
function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('Could not read the attachment.'))
    reader.readAsDataURL(file)
  })
}

function App() {
  const [prefs, setPrefs] = useState(initial)
  const [mode, setMode] = useState('chat')
  const [catalog, setCatalog] = useState({})
  const [configured, setConfigured] = useState(null)
  const [modal, show] = useState(null)
  const [preview, setPreview] = useState('')
  const [items, setItems] = useState([])
  const [id, setId] = useState(null)
  const [messages, setMessages] = useState([])
  const [text, setText] = useState('')
  const [images, setImages] = useState([])
  const [reading, setReading] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const input = useRef(),
    files = useRef(),
    feed = useRef(),
    request = useRef()
  const follow = useRef(true)
  const group = mode === 'video' ? 'videos/models' : 'models'
  const models = React.useMemo(() => modelsFor(mode, catalog[group]), [mode, catalog, group])
  const model = models.find((m) => m.id === prefs[mode]) || models[0]
  const empty = !messages.length
  const locked = Boolean(busy) || reading
  const close = () => show(null)
  function savePrefs(change) {
    const next = { ...prefs, ...change }
    setPrefs(next)
    localStorage.setItem(settingsKey, JSON.stringify(next))
    close()
  }
  useEffect(() => {
    api('config')
      .then((r) => r.json())
      .then((c) => setConfigured(c.configured))
      .catch(() => setError('Start the local server with npm run dev.'))
    keys(store)
      .then(async (ids) => {
        const list = await Promise.all(
          ids.filter((k) => k.startsWith('meta-')).map((k) => get(k, store)),
        )
        setItems(list.filter(Boolean).sort((a, b) => b.time - a.time))
      })
      .catch(() => setError('History unavailable in this browser.'))
  }, [])
  useEffect(() => {
    if (catalog[group]) return
    api(group)
      .then((r) => r.json())
      .then((data) => setCatalog((old) => ({ ...old, [group]: data })))
      .catch(() => setCatalog((old) => ({ ...old, [group]: [] })))
  }, [group])
  useEffect(() => {
    if (feed.current && follow.current) feed.current.scrollTop = feed.current.scrollHeight
  }, [messages, busy])
  useEffect(() => {
    const el = input.current
    el.style.height = 'auto'
    el.style.height = el.scrollHeight + 'px'
  }, [text, mode])

  function reset(item = null, history = []) {
    setError('')
    setText('')
    setImages([])
    setMessages(history)
    setId(item?.id || null)
    setMode(item?.mode || 'chat')
    follow.current = true
    close()
    requestAnimationFrame(() => input.current.focus())
  }
  async function remove(chatId) {
    await Promise.all([del(chatId, store), del('meta-' + chatId, store)])
    setItems((list) => list.filter((m) => m.id !== chatId))
    if (chatId === id) reset()
  }
  async function attach(list) {
    if (locked || !list.length) return
    setError('')
    if (images.length + list.length > (mode === 'video' ? 1 : 4))
      return setError(
        mode === 'video'
          ? 'Use one image as the first video frame.'
          : 'Attach up to four images per message.',
      )
    if (list.some((f) => !/^image\/(png|jpeg|webp|gif)$/.test(f.type) || f.size > 5 * 1024 * 1024))
      return setError('Choose PNG, JPEG, WebP or GIF files up to 5 MB each.')
    setReading(true)
    try {
      setImages([...images, ...(await Promise.all(list.map(readImage)))])
    } catch (e) {
      setError(e.message)
    } finally {
      setReading(false)
    }
  }
  async function send(e) {
    e.preventDefault()
    if (locked || (!text.trim() && !images.length)) return
    if (!configured) return show('Settings')
    if (images.length && !model.vision)
      return setError('Choose a model with image input or remove your attachment.')
    if (mode === 'video' && (!text.trim() || images.length > 1))
      return setError('Add a video prompt and at most one starting image.')
    const user = { role: 'user', text: text.trim(), images }
    const context = [...messages, user]
    const assistant = { role: 'assistant', model }
    const controller = new AbortController()
    request.current = controller
    follow.current = true
    setBusy({ chat: 'Thinking…', image: 'Creating image…', video: 'Starting video…' }[mode])
    setMessages(context)
    setError('')
    setText('')
    setImages([])
    let result
    try {
      result = await generate(
        { mode, model, messages: context, system: prefs.system },
        controller.signal,
        (partial, status) => {
          if (partial) setMessages([...context, { ...assistant, text: partial }])
          if (status) setBusy(status)
        },
      )
    } catch (e) {
      setMessages(messages)
      setText(text)
      setImages(images)
      if (!controller.signal.aborted) setError(e.message)
      else if (mode === 'video')
        setError('Stopped waiting. A submitted video may still finish and incur charges.')
      setBusy('')
      return
    }
    const completed = [...context, { ...assistant, ...result }]
    const chatId = id || crypto.randomUUID()
    const meta = {
      id: chatId,
      mode,
      title: context[0].text.slice(0, 80) || 'Image attachment',
      time: Date.now(),
    }
    setId(chatId)
    setMessages(completed)
    setBusy('')
    try {
      await set(chatId, completed, store)
      await set('meta-' + chatId, meta, store)
      setItems((list) => [meta, ...list.filter((i) => i.id !== chatId)])
    } catch {
      setError('Browser storage unavailable or full. This response was not saved.')
    }
  }
  const view = (url) => {
    setPreview(url)
    show('Image preview')
  }
  return (
    <div
      className={'app ' + (empty ? 'welcome' : 'conversation')}
      onDragOver={(e) => {
        e.preventDefault()
        if (!locked) setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.relatedTarget) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        attach([...e.dataTransfer.files])
      }}
    >
      <header>
        <IconButton label="Chat history" disabled={locked} onClick={() => show('Chat history')}>
          <PanelLeft />
        </IconButton>
        <i />
        <strong>Daylight</strong>
        <button className="new" disabled={locked} onClick={() => reset()}>
          <SquarePen size={17} />
          New chat
        </button>
        <IconButton label="Settings" onClick={() => show('Settings')}>
          <Gear />
        </IconButton>
      </header>
      {!empty && (
        <main
          ref={feed}
          onScroll={(e) => {
            const el = e.currentTarget
            follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 70
          }}
        >
          <div className="thread">
            {messages.map((message, i) => (
              <Message message={message} view={view} key={i} />
            ))}
            {busy && messages.at(-1)?.role === 'user' && (
              <div className="pending" role="status">
                <LoaderCircle size={18} />
                {busy}
              </div>
            )}
          </div>
        </main>
      )}
      <div className="center">
        {empty && (
          <>
            <Sunrise />
            <h1>What’s on your mind?</h1>
          </>
        )}
        <form onSubmit={send} className="composer">
          {!!images.length && (
            <div className="attachments">
              {images.map((url, i) => (
                <div key={i}>
                  <button type="button" onClick={() => view(url)}>
                    <img src={url} alt="Attached image" />
                  </button>
                  <IconButton
                    label="Remove image"
                    onClick={() => setImages(images.filter((_, j) => j !== i))}
                  >
                    <X size={13} />
                  </IconButton>
                </div>
              ))}
            </div>
          )}
          <textarea
            ref={input}
            placeholder={modes[mode].placeholder}
            rows="1"
            aria-label="Prompt"
            readOnly={!!busy}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setError('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                send(e)
              }
            }}
            onPaste={(e) => {
              if (e.clipboardData.files.length) {
                e.preventDefault()
                attach([...e.clipboardData.files])
              }
            }}
          />
          <div className="tools">
            <input
              ref={files}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp,image/gif"
              multiple={mode !== 'video'}
              onChange={(e) => {
                attach([...e.target.files])
                e.target.value = ''
              }}
            />
            <IconButton
              label="Attach images"
              disabled={locked}
              onClick={() => files.current.click()}
            >
              <Plus size={22} />
            </IconButton>
            <button
              type="button"
              className="picker"
              disabled={locked}
              onClick={() => show('Choose model')}
              title="Choose model"
            >
              <Symbol id={model.id} />
              <span>{model.name}</span>
              <ChevronDown size={15} />
            </button>
            {busy ? (
              <IconButton key="stop" label="Stop" onClick={() => request.current.abort()}>
                <Square size={16} fill="currentColor" />
              </IconButton>
            ) : (
              <button
                key="send"
                className="icon"
                disabled={reading || (!text.trim() && !images.length)}
                aria-label="Send"
                title="Send"
              >
                <ArrowUp size={23} />
              </button>
            )}
          </div>
        </form>
        <nav aria-label="Output type">
          {Object.entries(modes).map(([key, { label, icon: Icon }]) => (
            <button
              key={key}
              disabled={locked}
              aria-pressed={mode === key}
              onClick={() => {
                setMode(key)
                setError('')
                input.current.focus()
              }}
            >
              <Icon size={17} />
              {label}
            </button>
          ))}
        </nav>
        {error && (
          <div className="error" role="alert">
            {error}
            <IconButton label="Dismiss" onClick={() => setError('')}>
              <X size={16} />
            </IconButton>
          </div>
        )}
      </div>
      {dragging && <div className="drop">Drop images here</div>}
      {modal && (
        <Modal key={modal} title={modal} close={close} drawer={modal === 'Chat history'}>
          {modal === 'Choose model' && (
            <ModelList
              models={models}
              selected={model.id}
              offline={catalog[group]?.length === 0}
              onSelect={(m) => {
                savePrefs({ [mode]: m.id })
                setError('')
              }}
            />
          )}
          {modal === 'Chat history' && (
            <History
              items={items}
              active={id}
              newChat={() => reset()}
              open={async (item) => reset(item, await get(item.id, store))}
              remove={remove}
            />
          )}
          {modal === 'Settings' && (
            <Settings
              configured={configured}
              system={prefs.system || ''}
              save={(system) => savePrefs({ system })}
            />
          )}
          {modal === 'Image preview' && <Lightbox url={preview} />}
        </Modal>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')).render(<App />)
