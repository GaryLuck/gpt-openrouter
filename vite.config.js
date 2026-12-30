import { defineConfig, loadEnv } from 'vite'
import { api } from './server.js'

export default defineConfig(({ mode }) => {
  const key = loadEnv(mode, process.cwd(), 'OPENROUTER_').OPENROUTER_API_KEY?.trim()
  const setup = (server) => {
    server.middlewares.use('/api', api(key))
  }
  const local = { host: '127.0.0.1', cors: false }
  return {
    server: local,
    preview: local,
    plugins: [{ name: 'openrouter-local', configureServer: setup, configurePreviewServer: setup }],
  }
})
