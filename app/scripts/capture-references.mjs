// Review-only fixtures use production components; proposed styles never enter the app.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const name = process.argv[2];
if (process.argv.length !== 3 || !/^[a-zA-Z0-9_-]+$/.test(name)) throw new Error('Provide one safe numbered capture name.');
const root = resolve('app');
const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ColumnJobCard } from '/src/features/workspace/ColumnJobCard.tsx';
import '/src/styles/base.css';
import '/src/features/workspace/column-workspace.css';
const jobs = [
  ['SECS 0.6.18 proxy fix real model qualification', '90ee691d3' + '0'.repeat(43) + '0b9cc67f5703', 'mol_from_1h_spectrum_formula', 'pause'],
  ['NMRPeak SDK qualification CHF', 'aaca33e6d' + '1'.repeat(43) + 'fc799d6b6def', 'mol_from_1h_13c_formula', 'play']
];
const variants = [['Current', 'current'], ['Mono · 93.75%', 'mono15'], ['Mono · 87.5%', 'mono14'], ['Compact · 12em', 'balanced']];
createRoot(document.getElementById('root')).render(
 <main className="column-workspace-root column-workspace" style={{display:'grid',width:'100%',height:'auto',fontFamily:'"Liberation Sans",sans-serif'}}>
  {variants.map(([title, variant]) => <section key={variant} className={variant+' column-workspace__content'}>
   <h1>{title}</h1>
   {jobs.map(([title, ref, kind, status], index) => <ColumnJobCard key={ref}
    activation={{label:'Open '+title,disabled:false,selected:index===0,onActivate:()=>{}}}
    identityColorKey={0}
    source={{kind:'persisted',job:{description:title,jobRef:'job:'+ref,analysisKindRef:kind,state:status==='pause'?'closed':'open'}}}
   />)}
  </section>)}
 </main>
);

`;
const css = `
main.column-workspace {grid-template-columns:repeat(4,minmax(0,1fr));gap:24px;padding:24px;}
main > section {min-width:0;display:flex;flex-direction:column;gap:16px;padding:0;}
section h1 {font:500 16px/1.5 sans-serif;color:var(--color-text-muted);}
:is(.mono15,.mono14,.balanced) .detail-facts dt:empty + dd {color:var(--color-text-muted);}
.balanced .detail-facts dt:empty + dd > .opaque-identifier:not([data-expanded="true"]) {max-inline-size:min(100%,12em);}
:is(.mono15,.mono14) .detail-facts dt:empty + dd {font-family:var(--font-stack-mono);}
.mono15 .detail-facts dt:empty + dd {font-size:.9375em;}
.mono14 .detail-facts dt:empty + dd {font-size:.875em;}
:is(.mono15,.mono14,.balanced) .detail-facts dt:empty + dd .copy-value-button:is(:hover,:focus-visible) {color:var(--color-secondary-fg);}
:is(.mono15,.mono14,.balanced) .detail-facts dt:empty + dd .copy-value-button {color:var(--color-text-muted);}
`;
const server = await createServer({root, cacheDir:'/tmp/vite-reference-cache', server:{host:'127.0.0.1',port:5177,strictPort:true,fs:{allow:['/work']}},
 plugins:[{name:'reference-review',resolveId(id){if(id==='/reference-entry.tsx') return id;},load(id){if(id==='/reference-entry.tsx') return entry;},configureServer(server){server.middlewares.use(async (req,res,next)=>{
  if(req.url==='/reference-review'){res.setHeader('Content-Type','text/html');res.end(await server.transformIndexHtml(req.url,'<html><head><style>'+css+'</style></head><body><div id="root"></div><script type="module" src="/reference-entry.tsx"></script></body></html>'));}
  else next();
 });}}]});
let browser;
try {
 await server.listen();
 browser = await chromium.launch();
 const page = await browser.newPage({viewport:{width:1600,height:1000},deviceScaleFactor:2});
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 page.on('console',message=>{if(message.type()==='error') errors.push(message.text());});
 await page.context().grantPermissions(['clipboard-read','clipboard-write']);
 await page.goto('http://127.0.0.1:5177/reference-review');
 try {await page.locator('.detail-card').nth(7).waitFor({timeout:15000});}
 catch(error){throw new Error('Reference preview did not render: '+errors.join('; '),{cause:error});}
 await page.evaluate(()=>document.fonts.ready);
 await page.waitForFunction(()=>document.querySelectorAll('.opaque-identifier[data-measuring="true"]').length===0);
 const measurements={};
 for(const theme of ['light','dark']) {
  await page.evaluate(theme=>{document.activeElement?.blur();document.documentElement.classList.toggle('dark-mode',theme==='dark');},theme);
  measurements[theme] = {};
  for (const [layout,width,fontSize] of [['normal',1600,16],['narrow',1280,16],['enlarged',1600,32]]) {
   await page.setViewportSize({width,height:1000});
   await page.evaluate(size=>document.documentElement.style.fontSize=size+'px',fontSize);
   await page.waitForTimeout(250);
   await page.locator('main').screenshot({path:'/output/'+name+'-'+theme+(layout==='normal'?'':'-'+layout)+'.png'});
   measurements[theme][layout]=await page.locator('section').evaluateAll(sections=>sections.map(section=>{
    const ref=section.querySelector('dd'); const style=getComputedStyle(ref);
    const copy=ref.querySelector('button.copy-value-button').getBoundingClientRect();
    return {variant:section.className,fontSize:style.fontSize,fontFamily:style.fontFamily,color:style.color,copyTarget:{width:copy.width,height:copy.height},overflow:section.scrollWidth>section.clientWidth};
   }));
  }
  await page.evaluate(()=>{document.activeElement?.blur();document.documentElement.style.fontSize='16px';});
  await page.setViewportSize({width:1600,height:1000});
  const reference = page.locator('.balanced .detail-card').first().locator('dd').first();
  const disclosure = reference.locator('button.opaque-identifier__text');
  await disclosure.focus();
  await disclosure.press('Enter');
  if(await disclosure.getAttribute('aria-expanded')!=='true') throw new Error('Keyboard reference expansion failed.');
  await page.waitForTimeout(250);
  await page.locator('main').screenshot({path:'/output/'+name+'-'+theme+'-expanded.png'});
  const expandedWidth=await reference.locator('.opaque-identifier').evaluate(node=>node.getBoundingClientRect().width);
  const availableWidth=await reference.evaluate(node=>node.getBoundingClientRect().width);
  if(Math.abs(expandedWidth-availableWidth)>1) throw new Error('Expanded reference is not using the full available row.');
  await disclosure.press('Enter');
  if(await disclosure.getAttribute('aria-expanded')!=='false') throw new Error('Keyboard reference collapse failed.');
  const copy=reference.getByRole('button',{name:/Copy job reference/i});
  await copy.focus();
  const outline=await copy.evaluate(button=>getComputedStyle(button).outlineWidth);
  await copy.press('Enter');
  const clipboard=await page.evaluate(()=>navigator.clipboard.readText());
  if(clipboard!=='job:90ee691d3'+'0'.repeat(43)+'0b9cc67f5703') throw new Error('Copy changed the complete reference.');
  measurements[theme].keyboard={expanded:true,collapsed:true,copyExact:true,copyFocusOutline:outline,expandedWidth,availableWidth};

 }
 if(errors.length) throw new Error(errors.join('; '));
 const monoFontLoaded=await page.evaluate(()=>document.fonts.check('15px "NMR Mono"'));
 if(!monoFontLoaded) throw new Error('The bundled reference font did not load.');
 const sourcePaths=['src/styles/base.css','src/assets/fonts/liberation-mono-2.1.5/LiberationMono-Regular.ttf','scripts/capture-references.mjs','src/features/workspace/ColumnJobCard.tsx','src/features/workspace/column-workspace.css','src/ui/DetailFacts.tsx','src/ui/detail-facts.css','src/ui/OpaqueIdentifier.tsx','src/ui/opaque-identifier.css','src/ui/copy-value-button.css','src/styles/palette.css'];
 const sourceSha256=Object.fromEntries(await Promise.all(sourcePaths.map(async path=>[path,createHash('sha256').update(await readFile(resolve(root,path))).digest('hex')])));
 await writeFile('/output/'+name+'-capture.json',JSON.stringify({monoFontLoaded,sourceSha256,baseCommit:process.env.UI_REVIEW_BASE_COMMIT,renderer:browser.version(),fixtures:'Synthetic job references; actual ColumnJobCard and workspace ancestors. Review-only CSS for compared reference variants and Liberation Sans font to provide real bold weights in the pinned renderer.',measurements},null,2)+'\n');
} finally {if(browser) await browser.close();await server.close();}
