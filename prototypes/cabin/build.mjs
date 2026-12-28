// Local assembly only. The output embeds both portraits and the product photo.
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const dist = join(here, '../../dist')
const [wear, hold, source, out] = process.argv.slice(2)
if (!out) throw Error('Expected wear.png hold.png product.avif output.html')
const binary = path => readFileSync(path).toString('base64')
const json = path => JSON.parse(readFileSync(path,'utf8'))
const assets = {
  wear:binary(wear), hold:binary(hold), source:binary(source),
  glb:binary(join(dist,'scarf.glb')), wav:binary(join(dist,'narration.wav')),
  show:json(join(here,'show.json')), cues:json(join(dist,'cues.json'))
}
const modules = process.env.OPENLIVE_MODULES || join(here, '../studio/node_modules')
const bundle = execFileSync(join(modules,'.bin/esbuild'),
  ['cabin.js','--bundle','--format=iife','--minify','--target=es2020'],{
    cwd:here, encoding:'utf8', maxBuffer:4000000, env:{...process.env, NODE_PATH:modules}
  })
const escape = str => str.replace(/<\/script/gi,'<\\/script')
writeFileSync(out,readFileSync(join(here,'index.html'),'utf8')
  .replace('__ASSETS__',()=>escape(JSON.stringify(assets))).replace('__CODE__',()=>escape(bundle)),{mode:0o600})
