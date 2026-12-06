// Auditoria AURAVIZ-152: alvos < 44 px, texto < 12 px, h1 por tela, botões sem nome. Uso: npm run dev & node scripts/audit-a11y.cjs
const { chromium } = require('playwright')
const base=process.env.WINFIT_URL||"http://127.0.0.1:5173/"
const routes=['/','/home','/training','/calisthenics','/pelvic','/nutrition','/routine','/assistant','/progress','/library','/profile','/player','/session/S1']
;(async()=>{
 const b=await chromium.launch(); const out={}
 for(const theme of ['light','dark']) for(const w of [390,320]){
  const ctx=await b.newContext({viewport:{width:w,height:800},isMobile:true,hasTouch:true,colorScheme:theme}); const p=await ctx.newPage()
  await p.goto(base); await p.waitForTimeout(500)
  await p.evaluate(async()=>{localStorage.clear();const {useStore}=await import('/src/lib/store.ts');const s=useStore.getState()
   s.completeOnboarding({goal:'health',experience:'none',currentState:'sometimes',location:'gym_full',equipment:['halteres','barra','banco','maquinas','polia','peso_corporal'],frequency:3,sessionTimeMin:30,limitations:[],biometrics:{},version:1})
   s.startWorkout?.call?.(s)
  }).catch(e=>console.log('seed',e.message))
  for(const r of routes){
   await p.goto(`${base}#${r}`); await p.waitForTimeout(400); 
   const res=await p.evaluate(()=>{
    const vis=e=>{const r=e.getBoundingClientRect();const cs=getComputedStyle(e);return r.width>0&&r.height>0&&cs.visibility!=='hidden'&&cs.display!=='none'}
    const small=[...document.querySelectorAll('a[href],button,input:not([type=hidden]):not(.sr-only),select,textarea,summary,[role=button],[role=tab]')].filter(vis).filter(e=>{let t=e;if(/INPUT/.test(e.tagName)&&e.closest('label'))t=e.closest('label');const r=t.getBoundingClientRect();return r.height<43.5||r.width<43.5}).map(e=>`${e.tagName}.${(e.className+'').slice(0,30)}[${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}] ${(e.textContent||'').trim().slice(0,20)}`)
    const tiny=new Set();document.querySelectorAll('body *').forEach(e=>{if(![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))return;if(!vis(e))return;const f=parseFloat(getComputedStyle(e).fontSize);if(f<12)tiny.add(`${e.tagName}.${(e.className+'').slice(0,25)} ${f}px "${e.textContent.trim().slice(0,15)}"`)})
    const noname=[...document.querySelectorAll('button,a[href],input,select,textarea')].filter(vis).filter(e=>!(e.getAttribute('aria-label')||e.textContent.trim()||e.labels?.length||e.getAttribute('aria-labelledby')||e.title)).map(e=>e.tagName+'.'+e.className)
    const sym=[...document.querySelectorAll('button')].filter(vis).filter(e=>/^[✓✕+−×]$/.test(e.textContent.trim())&&!e.getAttribute('aria-label')).map(e=>e.textContent.trim())
    const h1=[...document.querySelectorAll('h1')].filter(vis).length
    return {small,tiny:[...tiny],noname,sym,h1,overflow:document.documentElement.scrollWidth>innerWidth+1}
   })
   out[`${theme}/${w}${r}`]=res
  }
  await ctx.close()
 }
 await b.close()
 const agg={}
 for(const [k,v] of Object.entries(out)){const r=k.split('/').slice(1).join('/').replace(/^\d+/,'');for(const t of ['small','tiny','noname','sym']) for(const x of v[t]) (agg[t+' '+r]??=new Set()).add(x); if(v.h1!==1)(agg['h1 '+r]??=new Set()).add(v.h1); if(v.overflow)(agg['overflow '+r]??=new Set()).add(k)}
 for(const [k,v] of Object.entries(agg)) console.log(k,'\n   ',[...v].slice(0,12).join('\n    '))
})()
