// Review-only fixtures use production components; proposed styles never enter the app.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const name = process.argv[2];
if (process.argv.length !== 3 || !/^[a-zA-Z0-9_-]+$/.test(name)) throw new Error('Provide one safe numbered capture name.');
const output = '/output/input/'+name;
await mkdir(output,{recursive:true});
const root = resolve('app');
const entry = `
import React from 'react';
import { createRoot } from 'react-dom/client';
import { Popover } from '@base-ui/react/popover';
import { CopyValueButton } from '/src/ui/CopyValueButton.tsx';
import { ColumnJobCard } from '/src/features/workspace/ColumnJobCard.tsx';
import { InteractiveCard } from '/src/features/workspace/InteractiveCard.tsx';
import { DetailFacts, ReferenceFact } from '/src/ui/DetailFacts.tsx';
import { OpaqueIdentifier } from '/src/ui/OpaqueIdentifier.tsx';
import { CompactCardHeading } from '/src/ui/CompactCardHeading.tsx';
import { StatusIcon } from '/src/ui/StatusDisplay.tsx';
import { analysisIdentityColor } from '/src/ui/identity-color.ts';
import '/src/styles/base.css';
import '/src/features/workspace/column-workspace.css';
const jobs = [
  ['SECS 0.6.18 proxy fix real model qualification', '90ee691d3' + '0'.repeat(43) + '0b9cc67f5703', 'mol_from_1h_spectrum_formula', 'pause'],
  ['NMRPeak SDK qualification CHF', 'aaca33e6d' + '1'.repeat(43) + 'fc799d6b6def', 'mol_from_1h_13c_formula', 'play']
];
const variants = [['Current','current'],['Grouped with title','grouped'],['Copy icon','copyhead'],['Reference popover','refhead']];
function Reference({value}) {
 return <DetailFacts><ReferenceFact><OpaqueIdentifier value={value} label="Job reference" /></ReferenceFact></DetailFacts>;
}
function ReferenceButton({value}) {
 return <Popover.Root><Popover.Trigger className="copy-value-button review-reference-trigger" aria-label="Show job reference" title="Show job reference">
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3 6 21M18 3l-3 18M4 9h17M3 15h17" /></svg>
 </Popover.Trigger><Popover.Portal><Popover.Positioner className="review-reference-positioner" side="bottom" align="end" sideOffset={6}>
  <Popover.Popup className="review-reference-popup"><Popover.Title>Job reference</Popover.Title>
   <OpaqueIdentifier value={value} label="Job reference" abbreviate={false} />
  </Popover.Popup>
 </Popover.Positioner></Popover.Portal></Popover.Root>;
}
function ConceptCard({job,variant,index}) {
 const [title,ref,kind,status]=job;
 const activation={label:'Open '+title,disabled:false,selected:index===0,onActivate:()=>{}};
 if(variant==='current') return <ColumnJobCard activation={activation} identityColorKey={0}
  source={{kind:'persisted',job:{description:title,jobRef:'job:'+ref,analysisKindRef:kind,state:status==='pause'?'closed':'open'}}} />;
 const iconOnly=['copyhead','refhead'].includes(variant);
 const titleNode=<CompactCardHeading title={title}>{title}</CompactCardHeading>;
 const reference=<Reference value={'job:'+ref} />;
 return <InteractiveCard activation={activation} identityColor={analysisIdentityColor(kind,0)}
  heading={iconOnly?titleNode:<div className="review-heading">{titleNode}{reference}</div>}
  headingAccessory={<div className="review-head-icons">{variant==='copyhead'?<CopyValueButton value={'job:'+ref} label="Job reference" />:variant==='refhead'?<ReferenceButton value={'job:'+ref} />:null}<StatusIcon mark={status} label={status==='pause'?'Paused':'Open'} className="column-job-card__status" /></div>}>
  <DetailFacts><dt>Analysis</dt><dd><OpaqueIdentifier value={kind} label="Analysis kind" /></dd></DetailFacts>
 </InteractiveCard>;
}
createRoot(document.getElementById('root')).render(
 <main className="column-workspace-root column-workspace" style={{display:'grid',width:'100%',height:'auto',fontFamily:'"Liberation Sans",sans-serif'}}>
  {variants.map(([title,variant])=><section key={variant} className={variant+' column-workspace__content'}>
   <h1>{title}</h1>{jobs.map((job,index)=><ConceptCard key={job[1]} job={job} variant={variant} index={index} />)}
  </section>)}
 </main>
);
`;
const css = `
main.column-workspace {grid-template-columns:repeat(4,minmax(0,1fr));gap:24px;padding:24px;}
main > section {min-width:0;display:flex;flex-direction:column;gap:16px;padding:0;}
section h1 {font:500 16px/1.5 sans-serif;color:var(--color-text-muted);}
.grouped .detail-facts dt:empty + dd {color:var(--color-text-muted);}
.grouped :is(.detail-card-header__primary,.review-heading) {display:contents;}
main .grouped .detail-card-header {grid-template-areas:"title status" "ref ref";gap:.15rem .5rem;}
.grouped .detail-card-header .detail-facts-container {grid-area:ref;}
.grouped .compact-card-heading {grid-area:title;}
.grouped .detail-card-header__accessories {grid-area:status;}
.grouped .detail-facts dt:empty + dd {font-size:.875em;font-family:var(--font-stack-mono);}
.grouped .column-workspace__card-content {gap:.75rem;}
.grouped .detail-facts dt:empty + dd .copy-value-button {color:var(--color-text-muted);}
.grouped .detail-facts dt:empty + dd .copy-value-button:is(:hover,:focus-visible) {color:var(--color-secondary-fg);}
.grouped .detail-facts dt:empty + dd button.opaque-identifier__text[aria-expanded] {min-block-size:1.5rem;}
.grouped .detail-facts dt:empty + dd button.opaque-identifier__text[aria-expanded]:not([aria-disabled="true"]) {border-block-end:1px dotted currentColor;}
.review-head-icons {display:flex;align-items:center;gap:.35rem;}
:is(.copyhead,.refhead) .detail-card {container-type:inline-size;}
@container (max-width:18rem) {
 :is(.copyhead,.refhead) .review-head-icons {flex-direction:column-reverse;gap:.15rem;}
}
.review-head-icons .copy-value-button {color:var(--color-text-muted);}
.review-reference-positioner {z-index:100;}
.review-reference-popup {box-sizing:border-box;width:min(23rem,calc(100vw - 2rem));max-height:calc(100vh - 2rem);overflow:auto;padding:.75rem;border:1px solid var(--color-border-subtle);border-radius:.5rem;background:var(--color-secondary-bg);color:var(--color-secondary-fg);font-family:"Liberation Sans",sans-serif;box-shadow:0 .25rem 1rem color-mix(in srgb,var(--color-shadow) 20%,transparent);}
.review-reference-popup h2 {font:inherit;font-weight:700;margin:0 0 .5rem;}
.review-reference-popup .opaque-identifier {font-family:var(--font-stack-mono);}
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
 const page = await browser.newPage({viewport:{width:1600,height:1500},deviceScaleFactor:2});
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
   await page.setViewportSize({width,height:1500});
   await page.evaluate(size=>document.documentElement.style.fontSize=size+'px',fontSize);
   await page.waitForTimeout(250);
   await page.locator('main').screenshot({path:output+'/'+theme+(layout==='normal'?'':'-'+layout)+'.png'});
   if(layout==='normal') for(const section of await page.locator('section').all()) {
    const concept=await section.evaluate(node=>node.classList[0]);
    await section.screenshot({path:output+'/'+theme+'-'+concept+'.png'});
   }
   measurements[theme][layout]=await page.locator('section').evaluateAll(sections=>sections.map(section=>{
    const iconOnly=section.matches('.copyhead,.refhead');
    const ref=iconOnly?section.querySelector('.review-head-icons'):section.querySelector('dd'); const style=getComputedStyle(ref);
    const copy=ref.querySelector('button.copy-value-button').getBoundingClientRect();
    const disclosure=ref.querySelector('button.opaque-identifier__text')?.getBoundingClientRect();
    return {variant:section.className,fontSize:style.fontSize,fontFamily:style.fontFamily,color:style.color,copyTarget:{width:copy.width,height:copy.height},disclosureTarget:disclosure?{width:disclosure.width,height:disclosure.height}:null,overflow:section.scrollWidth>section.clientWidth};
   }));
  }
  await page.evaluate(()=>{document.activeElement?.blur();document.documentElement.style.fontSize='16px';});
  await page.setViewportSize({width:1600,height:1500});
  const reference = page.locator('.grouped .detail-card').first().locator('dd').first();
  const disclosure = reference.locator('button.opaque-identifier__text');
  await disclosure.focus();
  await disclosure.press('Enter');
  if(await disclosure.getAttribute('aria-expanded')!=='true') throw new Error('Keyboard reference expansion failed.');
  await page.waitForTimeout(250);
  await page.locator('main').screenshot({path:output+'/'+theme+'-expanded.png'});
  const expandedWidth=await reference.locator('.opaque-identifier').evaluate(node=>node.getBoundingClientRect().width);
  const availableWidth=await reference.evaluate(node=>node.getBoundingClientRect().width);
  if(Math.abs(expandedWidth-availableWidth)>1) throw new Error('Expanded reference is not using the full available row.');
  await disclosure.press('Enter');
  if(await disclosure.getAttribute('aria-expanded')!=='false') throw new Error('Keyboard reference collapse failed.');
  const copy=reference.getByRole('button',{name:/Copy job reference/i});
  await copy.focus();
  const outline=await copy.evaluate(button=>getComputedStyle(button).outlineWidth);
  const expectedReference='job:90ee691d3'+'0'.repeat(43)+'0b9cc67f5703';
  await page.evaluate(value=>navigator.clipboard.writeText(value),'before-grouped-'+theme);
  await copy.press('Enter');
  await page.waitForFunction(async expected=>await navigator.clipboard.readText()===expected,expectedReference);
  const trigger=page.locator('.refhead').getByRole('button',{name:'Show job reference'}).first();
  await trigger.focus();await trigger.press('Enter');
  const popup=page.locator('.review-reference-popup');await popup.waitFor();
  await page.screenshot({path:output+'/'+theme+'-popover.png',clip:await page.locator('main').boundingBox()});
  const cardBox=await page.locator('.refhead').boundingBox();const popupBox=await popup.boundingBox();
  const left=Math.min(cardBox.x,popupBox.x);const top=Math.min(cardBox.y,popupBox.y);
  await page.screenshot({path:output+'/'+theme+'-popover-detail.png',clip:{x:left,y:top,width:Math.max(cardBox.x+cardBox.width,popupBox.x+popupBox.width)-left,height:Math.max(cardBox.y+cardBox.height,popupBox.y+popupBox.height)-top}});
  await page.evaluate(value=>navigator.clipboard.writeText(value),'before-popover-'+theme);
  await popup.getByRole('button',{name:/Copy job reference/i}).click();
  await page.waitForFunction(async expected=>await navigator.clipboard.readText()===expected,expectedReference);
  await page.keyboard.press('Escape');await popup.waitFor({state:'hidden'});
  if(!await trigger.evaluate(node=>node===document.activeElement)) throw new Error('Reference popover did not restore focus.');
  measurements[theme].popover={independentClipboardCheck:true,copyExact:true,escapeClosed:true,focusRestored:true};
  measurements[theme].keyboard={independentClipboardCheck:true,expanded:true,collapsed:true,copyExact:true,copyFocusOutline:outline,expandedWidth,availableWidth};

 }
 if(errors.length) throw new Error(errors.join('; '));
 const monoFontLoaded=await page.evaluate(()=>document.fonts.check('15px "NMR Mono"'));
 if(!monoFontLoaded) throw new Error('The bundled reference font did not load.');
 const sourcePaths=['src/styles/base.css','src/assets/fonts/liberation-mono-2.1.5/LiberationMono-Regular.ttf','scripts/capture-references.mjs','src/features/workspace/ColumnJobCard.tsx','src/features/workspace/column-workspace.css','src/ui/DetailFacts.tsx','src/ui/detail-facts.css','src/ui/OpaqueIdentifier.tsx','src/ui/opaque-identifier.css','src/ui/copy-value-button.css','src/styles/palette.css'];
 const sourceSha256=Object.fromEntries(await Promise.all(sourcePaths.map(async path=>[path,createHash('sha256').update(await readFile(resolve(root,path))).digest('hex')])));
 await writeFile(output+'/capture.json',JSON.stringify({monoFontLoaded,sourceSha256,baseCommit:process.env.UI_REVIEW_BASE_COMMIT,renderer:browser.version(),fixtures:'Synthetic job references; production ColumnJobCard baseline; layout concepts compose the existing card, heading, reference and status primitives. Review-only styles and Liberation Sans UI font for real bold weights in the pinned renderer.',measurements},null,2)+'\n');
} finally {if(browser) await browser.close();await server.close();}
