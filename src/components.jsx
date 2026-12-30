import React, { useEffect, useRef, useState } from 'react'
import {
  X,
  Search,
  Check,
  Copy,
  Trash2,
  Download,
  Plus,
  Image as Picture,
  MessageCircle,
  Boxes,
  Video,
  ChevronRight,
} from 'lucide-react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import openai from '@lobehub/icons-static-svg/icons/openai.svg'
import google from '@lobehub/icons-static-svg/icons/gemini-color.svg'
import anthropic from '@lobehub/icons-static-svg/icons/claude-color.svg'
import deepseek from '@lobehub/icons-static-svg/icons/deepseek-color.svg'
import grok from '@lobehub/icons-static-svg/icons/grok.svg'

export const modes = {
  chat: { icon: MessageCircle, label: 'Chat', placeholder: 'Ask anything…' },
  image: { icon: Picture, label: 'Image', placeholder: 'Describe an image to create…' },
  video: { icon: Video, label: 'Video', placeholder: 'Describe a video to generate…' },
}

export function Symbol({ id }) {
  const src = { openai, google, anthropic, deepseek, 'x-ai': grok }[id.split('/')[0]]
  return src ? <img src={src} alt="" width="19" height="19" /> : <Boxes size={19} />
}

export function Sunrise() {
  return (
    <svg className="sunrise" viewBox="0 0 144 80" fill="currentColor" aria-hidden="true">
      {Array.from({ length: 23 }, (_, i) => (
        <path
          key={i}
          transform={'rotate(' + (i - 11) * 7.6 + ' 72 66)'}
          d={
            'M70.8 31 L71.25 ' +
            (i % 2 ? 4 : 14) +
            ' Q72 ' +
            (i % 2 ? 2 : 12) +
            ' 72.75 ' +
            (i % 2 ? 4 : 14) +
            ' L73.2 31Z'
          }
        />
      ))}
      <path d="M43 65a29 29 0 0 1 58 0zM3 65Q72 62 141 65Q72 67 3 65M26 71Q68 68 118 71Q70 73 26 71M51 77Q68 75 93 77Q71 79 51 77" />
    </svg>
  )
}

export function IconButton({ label, children, ...props }) {
  return (
    <button type="button" className="icon" aria-label={label} title={label} {...props}>
      {children}
    </button>
  )
}

export function Modal({ title, close, children, drawer }) {
  const ref = useRef()
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={drawer ? 'drawer' : ''}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <section>
        <div className="modalHead">
          <h2>{title}</h2>
          <IconButton label="Close" onClick={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </section>
    </dialog>
  )
}

export function ModelList({ models, selected, onSelect, offline }) {
  const [query, setQuery] = useState('')
  const results = models.filter((m) =>
    (m.id + ' ' + m.name).toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <>
      <label className="search">
        <Search size={18} />
        <input
          autoFocus
          aria-label="Search models"
          placeholder="Search models"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {offline && <small>Live catalog unavailable. Showing suggested models.</small>}
      <div className="list">
        {results.map((m) => (
          <button key={m.id} className="modelRow" onClick={() => onSelect(m)}>
            <Symbol id={m.id} />
            <span>
              {m.name}
              <small>{m.id}</small>
            </span>
            {m.vision && <Picture size={16} aria-label="Supports image input" />}
            {m.id === selected && <Check color="var(--orange)" size={18} />}
          </button>
        ))}
        {!results.length && <p>No matching models.</p>}
      </div>
    </>
  )
}

export function History({ items, open, remove, newChat, active }) {
  const [confirm, setConfirm] = useState(null)
  return (
    <>
      <button className="new wide" onClick={newChat}>
        <Plus size={18} />
        New chat
      </button>
      <div className="list">
        {!items.length && <p>Your conversations will appear here.</p>}
        {items.map((item) => (
          <div key={item.id} className={'record ' + (active === item.id ? 'current' : '')}>
            {confirm === item.id ? (
              <>
                <span>Delete chat?</span>
                <button onClick={() => setConfirm(null)}>Cancel</button>
                <button className="danger" onClick={() => remove(item.id)}>
                  Delete
                </button>
              </>
            ) : (
              <>
                <button onClick={() => open(item)}>
                  <span>{item.title}</span>
                  <small>{new Date(item.time).toLocaleDateString()}</small>
                </button>
                <IconButton label="Delete chat" onClick={() => setConfirm(item.id)}>
                  <Trash2 size={16} />
                </IconButton>
              </>
            )}
          </div>
        ))}
      </div>
      <small>History is saved in this browser.</small>
    </>
  )
}

export function Settings({ configured, system, save }) {
  const [value, setValue] = useState(system)
  return (
    <>
      <details open={!configured}>
        <summary>
          OpenRouter{' '}
          <span className={configured ? 'ok' : ''}>
            {configured ? 'Key configured' : 'Key required'}
          </span>
          <ChevronRight size={16} />
        </summary>
        <p>
          Set <code>OPENROUTER_API_KEY</code> in <code>.env.local</code> in the project folder, then
          restart Vite. The key stays on the local server.
        </p>
        <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">
          Manage keys on OpenRouter ↗
        </a>
      </details>
      <label className="system">
        System prompt
        <textarea
          rows={5}
          placeholder="How should the assistant respond?"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <small>
        Applies to future chat and image requests. Model usage may incur OpenRouter charges.
      </small>
      <button className="save" onClick={() => save(value)}>
        Save settings
      </button>
    </>
  )
}

function Clip({ blob }) {
  const [url, setUrl] = useState()
  useEffect(() => {
    const src = URL.createObjectURL(blob)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [blob])
  return (
    <div>
      <video controls playsInline src={url} />
      <a download="daylight.mp4" href={url}>
        Save video
      </a>
    </div>
  )
}
function CopyText({ text }) {
  const [copied, set] = useState(false)
  return (
    <IconButton
      label={copied ? 'Copied' : 'Copy response'}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          set(true)
          setTimeout(() => set(false), 1800)
        } catch {
          window.alert('Clipboard unavailable. Select the response and copy it manually.')
        }
      }}
    >
      {copied ? <Check size={16} /> : <Copy size={16} />}
    </IconButton>
  )
}
export function Message({ message, view }) {
  const { role, text, images, video, model } = message
  const user = role === 'user'
  return (
    <article className={role}>
      {!user && (
        <div className="byline">
          <Symbol id={model.id} />
          {model.name}
        </div>
      )}
      {!!images?.length && (
        <div className="media">
          {images.map((url, i) => (
            <button key={i} onClick={() => view(url)}>
              <img alt={user ? 'Attachment' : 'Generated image'} src={url} />
            </button>
          ))}
        </div>
      )}
      {video && <Clip blob={video} />}
      {text &&
        (user ? (
          <div className="bubble">{text}</div>
        ) : (
          <div className="markdown">
            <Markdown
              remarkPlugins={[remarkGfm]}
              components={{
                a: (props) => (
                  <a href={props.href} target="_blank" rel="noreferrer">
                    {props.children}
                  </a>
                ),
                img: (props) => <span>{props.alt}</span>,
              }}
            >
              {text}
            </Markdown>
            <CopyText text={text} />
          </div>
        ))}
    </article>
  )
}
export function Lightbox({ url }) {
  return (
    <>
      <img className="full" src={url} alt="Full size" />
      <a className="save" download={'daylight.' + url.split(';')[0].split('/')[1]} href={url}>
        <Download size={16} />
        Save image
      </a>
    </>
  )
}
