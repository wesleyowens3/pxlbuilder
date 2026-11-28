// Builds both targets from src/app.html:
//   app/index.html             desktop (Electron) — local fonts and libraries, no network
//   dist/pxlbuilder-web.html   hosted page — CDN libraries, Google Fonts
const fs = require('fs'), path = require('path');
const R = (...p) => path.join(__dirname, ...p);
const src = fs.readFileSync(R('src/app.html'), 'utf8');
const sample = fs.existsSync(R('src/test.xml')) ? fs.readFileSync(R('src/test.xml'), 'utf8') : '<XmlState/>';
const cube = fs.readFileSync(R('brand/pxlbox-cube.svg'), 'utf8').trim();
const wordmark = fs.readFileSync(R('brand/pxlbuilder-wordmark.svg'), 'utf8').trim();
const workerSrc = fs.readFileSync(R('node_modules/meshoptimizer/meshopt_simplifier.js'), 'utf8') + '\n' + fs.readFileSync(R('src/stage-core.js'), 'utf8');
const withSample = src.replace('__STAGE_WORKER__', () => JSON.stringify(workerSrc).replace(/<\//g, '<\\/')).replace('__SAMPLE_XML__', JSON.stringify(sample).replace(/<\//g, '<\\/')).replace('__CUBE__', () => cube).replace('__WORDMARK__', () => wordmark);

fs.mkdirSync(R('dist'), { recursive: true });
fs.writeFileSync(R('dist/pxlbuilder-web.html'), withSample);

const app = R('app'); fs.rmSync(app, { recursive: true, force: true });
fs.mkdirSync(R('app/vendor'), { recursive: true }); fs.mkdirSync(R('app/fonts'), { recursive: true });
const nm = p => R('node_modules', p);
const copies = {
  'vendor/three.min.js': 'three/build/three.min.js',
  'vendor/OrbitControls.js': 'three/examples/js/controls/OrbitControls.js',
  'vendor/OBJLoader.js': 'three/examples/js/loaders/OBJLoader.js',
  'vendor/jszip.min.js': 'jszip/dist/jszip.min.js',
  'fonts/archivo-latin.woff2': '@fontsource-variable/archivo/files/archivo-latin-standard-normal.woff2',
  'fonts/archivo-latin-ext.woff2': '@fontsource-variable/archivo/files/archivo-latin-ext-standard-normal.woff2',
  'fonts/jetbrains-mono-latin.woff2': '@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
  'fonts/OFL-archivo.txt': '@fontsource-variable/archivo/LICENSE',
  'fonts/OFL-jetbrains-mono.txt': '@fontsource-variable/jetbrains-mono/LICENSE'
};
for (const [to, from] of Object.entries(copies)) fs.copyFileSync(nm(from), R('app', to));
fs.writeFileSync(R('app/fonts/fonts.css'), `@font-face{font-family:"Archivo Variable";font-style:normal;font-display:block;font-weight:100 900;font-stretch:62% 125%;src:url(archivo-latin.woff2) format("woff2-variations");unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2190-2199,U+2212,U+2215,U+FEFF,U+FFFD}
@font-face{font-family:"Archivo Variable";font-style:normal;font-display:block;font-weight:100 900;font-stretch:62% 125%;src:url(archivo-latin-ext.woff2) format("woff2-variations");unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1E00-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF}
@font-face{font-family:"JetBrains Mono Variable";font-style:normal;font-display:block;font-weight:100 800;src:url(jetbrains-mono-latin.woff2) format("woff2-variations")}
`);
let d = withSample
  .replace(/<!--FONTS-->[\s\S]*?<!--\/FONTS-->/, '<link rel="stylesheet" href="fonts/fonts.css">')
  .replace('https://cdn.jsdelivr.net/npm/three@0.147.0/build/three.min.js', 'vendor/three.min.js')
  .replace('https://cdn.jsdelivr.net/npm/three@0.147.0/examples/js/controls/OrbitControls.js', 'vendor/OrbitControls.js')
  .replace('https://cdn.jsdelivr.net/npm/three@0.147.0/examples/js/loaders/OBJLoader.js', 'vendor/OBJLoader.js')
  .replace('https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js', 'vendor/jszip.min.js');
if (/https:\/\/(cdn|fonts)/.test(d)) throw new Error('desktop build still references a CDN');
const csp = "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self' blob: data:; worker-src blob:";
d = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}"></head><body>\n${d}\n</body></html>\n`;
fs.writeFileSync(R('app/index.html'), d);
console.log('built app/index.html and dist/pxlbuilder-web.html');
