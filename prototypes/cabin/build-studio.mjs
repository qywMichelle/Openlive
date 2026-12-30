// Bundle the optional scene into the actual Studio home page. Never publish the private output.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {c4Hash, c4Text} from './c4.mjs'
import {answers, fallback} from './scene.mjs'
import {replyLead, returnClips} from './host.mjs'
import {viewers} from '../studio/simulation.js'
import {fileURLToPath} from 'node:url'
import {dirname, join} from 'node:path'
const here = dirname(fileURLToPath(import.meta.url))
const studio = join(here,'../studio')
const dist = join(here,'../../dist')
const modules = process.env.OPENLIVE_MODULES || join(studio,'node_modules')
const [wear,hold,source,out,avatar] = process.argv.slice(2)
if (!out) throw Error('Expected wear.png hold.png source.avif standalone.html')
const bytes = path => readFileSync(path).toString('base64')
const text = file => readFileSync(join(studio,file),'utf8')
const script = src => '<script>' + src.replace(/<\/script/gi,'<\\/script') + '</script>'
const bundle = execFileSync(join(modules,'.bin/esbuild'),['studio.mjs','--bundle','--minify','--target=es2020'],{
  cwd:here,env:{...process.env,NODE_PATH:modules},encoding:'utf8',maxBuffer:4000000
})
const assets = {wear:bytes(wear),hold:bytes(hold),source:bytes(source),glb:bytes(join(dist,'scarf.glb'))}
const homeAssets = {...assets}
const template = text('index.html')
for (const marker of ['<script src="app.js"></script>', '<link rel="stylesheet" href="studio.css">', 'src="room.svg"']) {
  if (template.split(marker).length !== 2) throw Error('Unexpected Studio template: ' + marker)
}
const home = template.replace('模拟直播间 · OpenLive Studio','圣诞雪屋 · OpenLive 直播间')
function pack(data) {
  return home.replace('<script src="app.js">',()=>script('globalThis.snowAssets='+JSON.stringify(data)) + script(bundle) + '<script src="app.js">')
}
mkdirSync(join(studio,'dist'),{recursive:true})

const show = JSON.parse(readFileSync(join(here,'show.json'),'utf8'))
const lines = [...show.map(row=>row[2].join('')), ...answers.map(a=>a[1]), fallback]
// Private, standalone preview only. Never add the take to the HTTP home.
if (process.env.OPENLIVE_C4) {
  const movie = readFileSync(process.env.OPENLIVE_C4)
  if (createHash('sha256').update(movie).digest('hex') !== c4Hash) {
    throw Error('Expected the verified AVA-09 C4 recording')
  }
  assets.c4 = movie.toString('base64')
  lines.push(c4Text)
}
// Older caches still work. Missing introductions are synthesized on demand.
const leads = viewers.flatMap(name=>['展开','转一圈','标签','流苏'].map(q=>replyLead(name,q)))
const audio = join(dist,'studio-clips.json')
if (process.env.OPENLIVE_MODELS) {
  execFileSync(process.env.OPENLIVE_PYTHON || join(studio,'.venv/bin/python'),
    ['-B',join(here,'preview_audio.py'),process.env.OPENLIVE_MODELS,audio],
    {input:JSON.stringify([...lines,...leads,...returnClips]),stdio:['pipe','inherit','inherit']})
}
const cached = JSON.parse(readFileSync(audio,'utf8'))
if (!lines.every(line => cached[line]?.trim().endsWith('{"done":true}'))) {
  throw Error('Rebuild speech with OPENLIVE_MODELS')
}
// The HTTP host needs just the fixed viewing replies, not a full offline show.
const views = ['展开','转一圈','标签','流苏'].map(view => answers.find(([pattern])=>pattern.test(view))[1])
const cabinHome = pack({...homeAssets,replyClips:[...views,...[...leads,...returnClips].filter(text=>cached[text])].map(text=>[text,cached[text]])})
assets.clips = Object.fromEntries(lines.map(line => [line,cached[line]]))
if (avatar) assets.avatar = bytes(avatar)
const html = pack(assets)
  .replace('<link rel="stylesheet" href="studio.css">',()=>'<style>'+text('studio.css')+'</style>')
  .replace('src="room.svg"',()=> 'src="data:image/svg+xml;base64,' + bytes(join(studio,'room.svg')) + '"')
  .replace(/<script src="([a-z]+\.js)"><\/script>/g,(_,file)=>script(text(file)))
if (html.includes('<script src=') || html.includes('href="studio.css"') || html.includes('src="room.svg"')) {
  throw Error('Standalone Studio still depends on external assets')
}
writeFileSync(out,html,{mode:0o600, flag:assets.c4 ? 'wx' : 'w'})
writeFileSync(join(studio,'dist/cabin.html'),cabinHome,{mode:0o600})
