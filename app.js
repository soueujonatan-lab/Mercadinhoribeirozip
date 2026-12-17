(()=>{
const $=s=>document.querySelector(s);
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const num=v=>{const n=parseFloat(String(v==null?'':v).replace(/[^\d,.-]/g,'').replace(/\.(?=\d{3}(\D|$))/g,'').replace(',','.'));return isFinite(n)?n:NaN};
const brl=v=>{const n=num(v);return isNaN(n)?String(v):n.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let all=[],db,view=[],shown=0;const PAGE=60;

/* ---------- IndexedDB ---------- */
const open=()=>new Promise((ok,no)=>{const r=indexedDB.open('mercadinho-ribeiro',1);r.onupgradeneeded=()=>{r.result.createObjectStore('products',{keyPath:'code'});r.result.createObjectStore('meta')};r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)});
const tx=(stores,mode,fn)=>new Promise((ok,no)=>{const t=db.transaction(stores,mode);let o;try{o=fn(t)}catch(e){return no(e)}t.oncomplete=()=>ok(o&&o.result);t.onerror=t.onabort=()=>no(t.error||new Error('Falha no banco de dados'))});
const readAll=()=>tx('products','readonly',t=>t.objectStore('products').getAll());
const readMeta=()=>tx('meta','readonly',t=>t.objectStore('meta').get('info'));
const saveAll=(list,meta)=>tx(['products','meta'],'readwrite',t=>{const s=t.objectStore('products');s.clear();list.forEach(p=>s.put({code:p.code,name:p.name,unit:p.unit,price:p.price,barcode:p.barcode||''}));t.objectStore('meta').put(meta,'info')});

/* ---------- busca ---------- */
const prep=list=>{list.forEach(p=>{p.k=norm(p.name+' '+p.code+' '+p.barcode)});return list.sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'))};
function search(q){
 const f=norm(q);if(!f)return all;const ws=f.split(/\s+/);const digits=/^\d+$/.test(f);
 const sc=p=>{if(p.code===f||p.barcode===f||(digits&&f.length<=6&&+p.code===+f))return 0;const n=norm(p.name);if(n.startsWith(f))return 1;if(n.includes(' '+f))return 2;return 3};
 const r=[];for(const p of all){let ok=true;for(const w of ws)if(!p.k.includes(w)){ok=false;break}if(ok)r.push([sc(p),p])}
 return r.sort((a,b)=>a[0]-b[0]).map(x=>x[1]);
}
function card(p){const b=document.createElement('button');b.className='item';b.innerHTML=`<div><div class="nm">${esc(p.name)}</div><div class="sb">Cód. ${esc(p.code)} · ${esc(p.unit||'—')}</div></div><div class="pr">${esc(brl(p.price))}</div>`;b.onclick=()=>detail(p);return b}
function more(){const l=$('#list'),f=document.createDocumentFragment();view.slice(shown,shown+PAGE).forEach(p=>f.append(card(p)));shown=Math.min(view.length,shown+PAGE);l.append(f);$('#more').innerHTML=shown<view.length?'<div id="sent" style="height:1px"></div>':'';if(shown<view.length)io.observe($('#sent'))}
const io=new IntersectionObserver(e=>{if(e[0].isIntersecting){io.disconnect();more()}},{rootMargin:'400px'});
let raf;function render(){cancelAnimationFrame(raf);raf=requestAnimationFrame(()=>{const q=$('#q').value;$('#clr').hidden=!q;view=search(q);shown=0;$('#list').innerHTML='';io.disconnect();
 $('#count').textContent=q.trim()?`${view.length} resultado(s) de ${all.length} produtos`:`${all.length} produtos`;
 if(!view.length)$('#list').innerHTML='<div class="empty">Nenhum produto encontrado.</div>';else more()})}
function detail(p){$('#dName').textContent=p.name;$('#dPrice').textContent=brl(p.price);$('#dCode').textContent=p.code;$('#dUnit').textContent=p.unit||'—';$('#sheet').hidden=false}
function toast(m){const t=$('#toast');t.textContent=m;t.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>t.hidden=true,3500)}
async function refreshMeta(){const m=await readMeta();$('#upd').textContent=m&&m.date?'Atualizado em '+new Date(m.date).toLocaleDateString('pt-BR'):''}

/* ---------- leitura do relatório GDOOR ---------- */
const decode=buf=>{try{return new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch(e){return new TextDecoder('windows-1252').decode(buf)}};
function mapHeader(cells){const m={};cells.forEach((c,i)=>{const n=norm(c);if(!n)return;
 if(/barras|ean|gtin/.test(n))m.barcode=m.barcode??i;
 else if(/(preco|valor).*(venda|vda)|^venda$|^pv$/.test(n))m.price=i;
 else if(/^(cod|codigo|cod\.?|ref|referencia)\b/.test(n)||/^cod/.test(n))m.code=m.code??i;
 else if(/^(un|und|unid|unidade)\b/.test(n))m.unit=m.unit??i;
 else if(/descri|produto|nome/.test(n))m.name=m.name??i;
 else if(/preco|valor/.test(n)&&m.price==null)m.price2=i});
 if(m.price==null&&m.price2!=null)m.price=m.price2;
 return m.code!=null&&m.name!=null&&m.price!=null?m:null}
function parseReport(text){
 const ign=[],list=[],seen=new Set();let hasBarcode=false;
 const push=(o,ref)=>{const p={code:String(o.code||'').trim(),name:String(o.name||'').replace(/\s+/g,' ').trim(),unit:String(o.unit||'').trim(),price:String(o.price==null?'':o.price).trim(),barcode:String(o.barcode||'').trim()};
  if(!p.code||!p.name||isNaN(num(p.price))){ign.push(`${ref}: dados incompletos (${p.code||'sem código'} / ${p.name||'sem nome'} / ${p.price||'sem preço'})`);return}
  if(seen.has(p.code)){ign.push(`${ref}: código ${p.code} repetido no relatório (mantida a primeira ocorrência)`);return}
  seen.add(p.code);list.push(p)};
 const m=text.match(/const items\s*=\s*(\[[\s\S]*?\])\s*;\s*\n/);
 if(m){try{JSON.parse(m[1]).forEach((o,i)=>push(o,'Item '+(i+1)));hasBarcode=true;if(list.length)return{list,ign,hasBarcode}}catch(e){}}
 const doc=new DOMParser().parseFromString(text,'text/html');let map=null,n=0;
 doc.querySelectorAll('tr').forEach(tr=>{const cells=[...tr.children].map(c=>c.textContent.replace(/\s+/g,' ').trim());const h=mapHeader(cells);
  if(h){map=h;if(h.barcode!=null)hasBarcode=true;return}
  if(!map||cells.every(c=>!c))return;n++;const need=Math.max(...Object.values(map));if(cells.length<=need)return;
  push({code:cells[map.code],name:cells[map.name],unit:map.unit!=null?cells[map.unit]:'',price:cells[map.price],barcode:map.barcode!=null?cells[map.barcode]:''},'Linha '+n)});
 if(!map)throw new Error('Não encontrei as colunas de código, descrição e preço de venda neste arquivo. Confirme se é o relatório de produtos do GDOOR SLIM.');
 return{list,ign,hasBarcode};
}
function diff(old,res){
 const om=new Map(old.map(p=>[p.code,p])),nm=new Set(),d={novos:[],preco:[],dados:[],removidos:[],iguais:0,final:[]};
 for(const p of res.list){nm.add(p.code);const o=om.get(p.code);if(!res.hasBarcode&&o)p.barcode=o.barcode;
  if(!o){d.novos.push(p)}else{const ch=num(o.price)!==num(p.price);const sp=x=>String(x).replace(/\s+/g,' ').trim();const ot=sp(o.name)!==sp(p.name)||sp(o.unit)!==sp(p.unit)||(res.hasBarcode&&o.barcode!==p.barcode);
   if(ch)d.preco.push([o,p]);else if(ot)d.dados.push([o,p]);else d.iguais++}d.final.push(p)}
 d.removidos=old.filter(p=>!nm.has(p.code));return d}

/* ---------- atualização ---------- */
let pending=null;
async function onFile(e){const f=e.target.files[0];e.target.value='';if(!f)return;
 try{const text=decode(await f.arrayBuffer());const res=parseReport(text);
  if(!res.list.length)throw new Error('Nenhum produto válido foi encontrado no arquivo.');
  const d=diff(all,res);pending={d,name:f.name};showSummary(d,res,f.name)}
 catch(err){$('#mStep2').hidden=false;$('#mStep2').innerHTML=`<div class="warn">${esc(err.message)}</div><p class="muted">O catálogo atual não foi alterado.</p>`}}
const det=(t,arr,fn)=>arr.length?`<details><summary>${t} (${arr.length})</summary><ul>${arr.slice(0,60).map(x=>`<li>${fn(x)}</li>`).join('')}${arr.length>60?`<li>… e mais ${arr.length-60}</li>`:''}</ul></details>`:'';
function showSummary(d,res,fname){const s=$('#mStep2'),pctGone=all.length?d.removidos.length/all.length:0;
 s.hidden=false;$('#mStep1').hidden=true;
 s.innerHTML=`<p class="muted">Arquivo: ${esc(fname)}</p>
 ${pctGone>.3?`<div class="warn">Atenção: ${d.removidos.length} produtos (${Math.round(pctGone*100)}%) deixariam de existir. Confira se é o relatório completo.</div>`:''}
 <div class="sum"><div><b>${res.list.length}</b><span>produtos no relatório</span></div><div><b>${d.novos.length}</b><span>novos</span></div><div><b>${d.preco.length}</b><span>preços alterados</span></div><div><b>${d.removidos.length}</b><span>removidos</span></div><div><b>${d.dados.length}</b><span>outros dados alterados</span></div><div><b>${d.iguais}</b><span>sem alteração</span></div></div>
 ${det('Novos',d.novos,p=>`${esc(p.name)} — ${esc(brl(p.price))}`)}
 ${det('Preços alterados',d.preco,x=>`${esc(x[1].name)}: ${esc(brl(x[0].price))} → <b>${esc(brl(x[1].price))}</b>`)}
 ${det('Outros dados alterados',d.dados,x=>`${esc(x[0].name)} → ${esc(x[1].name)} (${esc(x[0].unit)}→${esc(x[1].unit)})`)}
 ${det('Removidos (não constam no novo relatório)',d.removidos,p=>`${esc(p.name)} — cód. ${esc(p.code)}`)}
 ${det('Linhas ignoradas',res.ign,x=>esc(x))}
 <p class="muted" style="font-size:13px">Ao confirmar, o catálogo atual será substituído por este relatório${d.removidos.length?', e os produtos removidos listados acima deixarão de aparecer':''}.</p>
 <button id="okBtn" class="btn red">Confirmar e substituir</button><button id="noBtn" class="btn">Cancelar</button>`;
 $('#noBtn').onclick=closeModal;$('#okBtn').onclick=async()=>{try{await saveAll(d.final,{date:new Date().toISOString(),source:fname});all=prep(d.final.map(p=>({...p})));render();await refreshMeta();closeModal();toast(`Catálogo atualizado: ${all.length} produtos`)}catch(e){s.insertAdjacentHTML('afterbegin',`<div class="warn">Falha ao salvar: ${esc(e.message)}. O catálogo anterior foi mantido.</div>`)}}}
function closeModal(){$('#modal').hidden=true;$('#mStep1').hidden=false;$('#mStep2').hidden=true;$('#mStep2').innerHTML='';pending=null}

/* ---------- inicialização ---------- */
async function init(){
 db=await open();let list=await readAll();
 if(!list.length){list=window.SEED.map(p=>({...p}));await saveAll(list,{date:null,source:'original'})}
 all=prep(list);render();refreshMeta();
}
$('#q').addEventListener('input',render);$('#clr').onclick=()=>{$('#q').value='';render();$('#q').focus()};
$('#menuBtn').onclick=()=>$('#modal').hidden=false;
document.addEventListener('click',e=>{if(e.target.closest('[data-close]')||e.target.classList.contains('ov')){$('#sheet').hidden=true;if(!$('#modal').hidden)closeModal()}});
$('#file').addEventListener('change',onFile);
$('#resetBtn').onclick=async()=>{if(!confirm('Restaurar os 1.163 produtos do relatório original? As alterações importadas serão perdidas.'))return;const l=window.SEED.map(p=>({...p}));await saveAll(l,{date:null,source:'original'});all=prep(l);render();refreshMeta();closeModal();toast('Catálogo original restaurado')};
const net=()=>{const n=$('#net');n.textContent=navigator.onLine?'online':'offline';n.className='net'+(navigator.onLine?' on':'')};addEventListener('online',net);addEventListener('offline',net);net();
let dip;addEventListener('beforeinstallprompt',e=>{e.preventDefault();dip=e;$('#installBtn').hidden=false});$('#installBtn').onclick=async()=>{if(dip){dip.prompt();dip=null;$('#installBtn').hidden=true}};
if('serviceWorker'in navigator&&location.protocol.startsWith('http'))navigator.serviceWorker.register('sw.js').catch(()=>{});
init().catch(e=>{$('#count').textContent='Erro ao abrir o banco local: '+e.message;all=prep(window.SEED.map(p=>({...p})));render()});
})();
