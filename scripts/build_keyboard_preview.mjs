// Assemble a private, single-file keyboard rehearsal without rewriting Studio logic.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import simulation from '../prototypes/studio/simulation.js'

const studio = fileURLToPath(new URL('../prototypes/studio/', import.meta.url))
const [avatar, audio, out] = process.argv.slice(2)
if (!out) throw Error('Expected avatar.vrm clips.json preview.html')
const text = file => readFileSync(studio + file, 'utf8')
const bytes = path => readFileSync(path).toString('base64')
const clips = JSON.parse(readFileSync(audio, 'utf8'))
const lines = simulation.keyboardShow.script
if (!lines.every(line => clips[line]?.trim().endsWith('{"done":true}'))) {
  throw Error('Missing keyboard speech. Regenerate clips with preview_audio.py')
}
const bundle = execFileSync(studio + 'node_modules/.bin/esbuild', [
  '--bundle', '--minify', '--format=iife', '--target=es2020', '--global-name=KeyboardMedia'
], {
  input: "export {mountProduct,mountAvatar} from './avatar.js';export {VoiceOutput} from './voice.mjs'",
  cwd: studio, encoding: 'utf8', maxBuffer: 4000000
})
const script = src => '<script>' + src.replace(/<\/script/gi, '<\\/script') + '</script>'
const media = [
  'const binary = data => Uint8Array.from(atob(data), c => c.charCodeAt(0))',
  'globalThis.OpenLiveKeyboard = {...KeyboardMedia, scene:keyboardShow,',
  'avatar:binary("' + bytes(avatar) + '").buffer,',
  'productURL:URL.createObjectURL(new Blob([binary("' + bytes(studio + 'dist/cloud75.glb') + '")])),',
  'clips:' + JSON.stringify(Object.fromEntries(lines.map(line => [line, clips[line]]))) + '}'
].join('\n')
const template = text('index.html')
for (const marker of ['<script src="app.js"></script>', '<link rel="stylesheet" href="studio.css">', 'src="room.svg"']) {
  if (template.split(marker).length !== 2) throw Error('Unexpected Studio template: ' + marker)
}
const html = template
  .replace('<link rel="stylesheet" href="studio.css">', () => '<style>' + text('studio.css') + '</style>')
  .replace('src="room.svg"', () => 'src="data:image/svg+xml;base64,' + bytes(studio + 'room.svg') + '"')
  .replace(/<script src="([a-z]+\.js)"><\/script>/g, (_, file) =>
    (file === 'app.js' ? script(bundle) + script(media) : '') + script(text(file)))
if (html.includes('<script src=') || html.includes('href="studio.css"') || html.includes('src="room.svg"')) {
  throw Error('Standalone Studio still depends on external assets')
}
writeFileSync(out, html, {mode: 0o600})
