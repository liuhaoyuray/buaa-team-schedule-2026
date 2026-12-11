import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';

const out = '../../../public/theme';
await build({
  entryPoints:['layers.mjs'],
  bundle:true,
  minify:true,
  format:'esm',
  target:'es2022',
  define:{'process.env.NODE_ENV':'"production"'},
  legalComments:'linked',
  outfile:join(out,'glisse.mjs')
});

const resolve = createRequire(import.meta.url);
const dom = createRequire(resolve.resolve('react-dom/package.json'));
const licenses = await Promise.all(['glisse','react','react-dom','scheduler'].map(async name=>{
  const manifest = (name==='scheduler' ? dom : resolve).resolve(name+'/package.json');
  const license = await readFile(join(dirname(manifest),'LICENSE'),'utf8');
  return name+'\n\n'+license.trimEnd();
}));
await writeFile(join(out,'glisse-licenses.txt'),licenses.join('\n\n')+'\n');
