# Daylight

A local React and Vite client for OpenRouter. Run it on your own machine with Node.js 22.13+ (tested with Node 24) and npm.

## Start

1. In the project directory, run `npm ci`.
2. Copy `.env.example` to `.env.local`. Set the following variable using your [OpenRouter key](https://openrouter.ai/keys). Alternatively, export it in the shell that starts Vite.

   ```dotenv
   OPENROUTER_API_KEY=replace_with_your_key
   ```

3. Run `npm run dev`. Open the local address Vite prints. Restart Vite after changing the key.

Keep the key out of source control and never add a `VITE_` prefix. The Node middleware in `vite.config.js` handles authenticated calls. Keep Vite bound to loopback. This single-user application has no login or spending limits.

## Use

- Choose **Chat**, **Image**, or **Video**, then click the model name to search OpenRouter's catalog. The image symbol in the picker indicates image input support. Suggested models appear if the catalog is unreachable. Availability and charges depend on your OpenRouter account and provider.
- Press **Enter** to send or **Shift+Enter** for a new line. Use **+**, paste, or drag and drop up to four images (PNG, JPEG, GIF or WebP, 5 MB each). The entire request must fit in 32 MB after encoding. Models may have lower limits.
- Chat streams Markdown. Image mode can return images with optional text. Click an image to enlarge and save it. For an edit, attach the image you want to change.
- Video sends only the latest prompt and an optional first frame. Keep the tab open while it generates. Stopping or closing the page stops polling and may leave a billable job running on OpenRouter.
- Use the top-left history button to reopen or delete saved chats. Settings lets you set a system prompt. Preferences and completed conversations, including media, are stored locally in this browser for the current origin. Clearing site data erases them. Local storage is unencrypted.
- The app runs locally. Inference uses OpenRouter and its providers. Chat and image requests include previous text and, for vision models, prior user attachments. Generated media is not automatically sent back. Start a new chat to reset context.

## Verify

Run `npm test` for offline tests, then `npm run build` and `npm run preview` to use the production bundle locally. Preview includes the same API middleware. Serving only the files in `dist/` will not provide the API.

The interface uses DM Sans and Newsreader from Fontsource, Lucide icons and provider logos from Lobe Icons. The landscape illustration was generated for this project.
