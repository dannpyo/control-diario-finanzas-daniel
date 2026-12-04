import {displayDates as D, icon, labelStatus as status} from './ui.mjs';
import * as P from './promotions.mjs';import * as E from './engine.mjs';
export function createPromoUI(ctx){let catalog=P.empty(),revision,filters={range:'today',bank:'',category:'',merchant:'',branch:'',instrument:'',min:'',type:''};const {esc,M,btn,row,card,fld,select,open,snapshot,save,download}=ctx;const state=()=>ctx.state(),day=()=>ctx.day();const set=async(c,options)=>{revision=await save(c,'promotions-catalog-v1',revision,options);catalog=c;ctx.render()};const instruments=()=>[...state().cards.map(c=>({...c,method:'credit'})),...(catalog.debitCards||[]).map(c=>({...c,method:'debit'}))];const list=()=>catalog.promotions;const find=id=>list().find(p=>p.id===id);const opts=()=>list().filter(p=>p.status!=='archived').map(p=>[p.id,`${p.merchant} · ${p.bank} · ${p.type==='combined'?'combinado':p.percent!=null?p.percent+'%':p.maxAdvertisedPercent!=null?'hasta '+p.maxAdvertisedPercent+'%':'sin porcentaje confirmado'}${p.verification!=='verified'?' · pendiente':''}`]);const canUseDebit=c=>c?.method==='debit'&&state().accounts.some(a=>a.id===c.accountId&&!a.archived);
const debitOptions=()=>instruments().filter(canUseDebit).map(c=>['debitcard:'+c.id,c.name]);
const instFor=value=>instruments().find(c=>(c.method==='credit'?'card:':'debitcard:')+c.id===value);
const revisionGuard=()=>({key:'promotions-catalog-v1',revision});
async function saveDebit(profile,guard){
    const next=structuredClone(catalog);
    next.debitCards??=[];
    const index=next.debitCards.findIndex(c=>c.id===profile.id);
    if(index>=0)next.debitCards[index]=profile;
    else next.debitCards.push(profile);
    await set(next,{guard});
}
async function saveAlongsideBook(next,saveBook) {
    await saveBook({...revisionGuard(),value:next});
    catalog=next;
    revision++;
}
async function moveDebitProfile(profile,id,saveBook) {
    const next=structuredClone(catalog);
    next.debitCards=(next.debitCards||[]).filter(c=>c.id!==id);
    if(profile)next.debitCards.push(profile);
    await saveAlongsideBook(next,saveBook);
}
async function addDemoDebitProfiles(profiles,saveBook) {
    const next=structuredClone(catalog);
    next.debitCards??=[];
    for(const profile of profiles){
        if(!next.debitCards.some(c=>c.id===profile.id || c.accountId===profile.accountId&&P.norm(c.bank)===P.norm(profile.bank))){
            next.debitCards.push(profile);
        }
    }
    await saveAlongsideBook(next,saveBook);
}
const fieldOptions=(values)=>[['','Todos'],...Array.from(new Set(values.filter(Boolean))).map(x=>[x,x])];
async function init(){const stored=await snapshot('promotions-catalog-v1');catalog=stored.value??P.empty();revision=stored.revision;}
function view(){let s=state(),d=day(),days=filters.range==='tomorrow'?[E.addDays(d,1)]:filters.range==='week'?Array.from({length:7},(_,i)=>E.addDays(d,i)):filters.range==='month'?Array.from({length:31},(_,i)=>E.addDays(d,i)).filter(x=>x.slice(0,7)===d.slice(0,7)): [d];let items=list().filter(p=>(filters.range==='all'||filters.range==='upcoming'&&p.startDate>d||filters.range==='ending'&&p.endDate>=d&&p.endDate<=E.addDays(d,3)||filters.range!=='upcoming'&&filters.range!=='ending'&&days.some(x=>P.validDate(p,x)))&&(!filters.verification||p.verification===filters.verification)&&(!filters.bank||P.norm(p.bank)===P.norm(filters.bank))&&(!filters.category||P.norm(p.category)===P.norm(filters.category))&&(!filters.merchant||P.merchantMatches(p,filters.merchant,true))&&(!filters.branch||P.branchMatches(p,filters.branch,filters.merchant))&&(!filters.instrument||P.eligible(p,instruments().find(c=>c.id===filters.instrument)))&&(!filters.min||(Math.max(p.percent??0,...Object.values(p.rateByModality||{})))>=Number(filters.min))&&(!filters.type||p.type===filters.type));let h=card('Promociones bancarias',`<p>Catálogo independiente. Los beneficios dependen de condiciones verificadas; nunca son efectivo anticipado.</p><div class="actions">${btn('¿Dónde vas a comprar?','promo-filter')}${btn('¿Con qué tarjeta pagar?','simulate')}${btn('Importar promociones JSON','promo-import')}${btn('Exportar catálogo','promo-export')}${btn('+ Promoción manual','promo-edit')}${btn('Tarjetas de débito','promo-debit')}${btn('Archivar vencidas','promo-archive')}${btn('Historial','promo-history')}</div>`+row('Filtro',({today:'Hoy',tomorrow:'Mañana',week:'Próximos 7 días',month:'Este mes',upcoming:'Próximas',ending:'Por vencer',all:'Todas'})[filters.range],[filters.merchant||'Todos los comercios',filters.branch].filter(Boolean).join(' · '))+'<details><summary>Respaldo privado de promociones</summary><p>Incluye el catálogo, las tarjetas de débito locales y el historial de actualizaciones. Guardalo en privado.</p>'+btn('Exportar respaldo privado de promociones','promo-private-export')+btn('Restaurar respaldo privado de promociones','promo-import')+'</details>');
let active=list().filter(p=>p.verification==='verified'&&P.validDate(p,d));let tomorrow=list().filter(p=>p.verification==='verified'&&P.validDate(p,E.addDays(d,1))); let pending=P.claims(s).filter(x=>x.expected&&x.credited<x.expected&&!['not_applied','expired'].includes(x.status));h+=card('Promociones de hoy',row('Verificadas vigentes',String(active.length))+`<p>Hoy (verificar tarjeta y condiciones): ${esc([...new Set(active.map(p=>p.category||p.merchant))].join(', ')||'Sin promociones registradas')}.</p><p>Mañana (verificar condiciones): ${esc([...new Set(tomorrow.map(p=>p.category||p.merchant))].join(', ')||'Sin promociones registradas')}.</p>`+list().filter(p=>p.status!=='archived'&&p.endDate>=d&&p.endDate<=E.addDays(d,3)).map(p=>`<p>${esc(p.merchant)} termina ${esc(D(p.endDate))}.</p>`).join('')+pending.filter(x=>x.t.expectedCreditDate&&x.t.expectedCreditDate<d).map(x=>`<p class="bad">Reintegro fuera de plazo: ${esc(x.t.description)} · ${M(x.expected-x.credited)}</p>`).join(''));
const daysShort=['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
const modes={physical:'Física',qr:'QR',google_pay:'Google Pay',apple_pay:'Apple Pay',merchant_app:'App del comercio',online:'En línea'};
h+=card('Beneficios registrados',items.length?items.map(p=>{
    const eligible=instruments().filter(c=>P.eligible(p,c));
    const label=p.status==='archived'?'Archivada':p.endDate&&p.endDate<d?'Vencida':status(p.verification||'pending');
    const rates=p.rateByModality?Object.entries(p.rateByModality).map(([key,value])=>(modes[key]||key)+' '+value+' %').join(' · '):
        p.percent!=null?p.percent+' %':p.maxAdvertisedPercent!=null?'Hasta '+p.maxAdvertisedPercent+' %':p.fixedAmount!=null?M(p.fixedAmount):'Por verificar';
    const type={combined:'Descuento y reintegro',discount:'Descuento',rebate:'Reintegro'}[p.type];
    const options=eligible.map(c=>{
        const u=P.usage(s,p,c,d),q=P.quote(s,p,c,{amount:1,date:d});
        return row(c.name,q.remaining==null?'Tope por confirmar':M(q.remaining),
            'Usado '+M(u.total)+(q.purchaseRemaining==null?'':' · Compras restantes '+M(q.purchaseRemaining)));
    }).join('');
    return `<article class="entry promo-entry">
        <div class="entry-heading"><span class="tile-icon">${icon('tags')}</span>
        <div><h3>${esc(p.merchant)} · ${esc(p.bank)}</h3><small>${esc(type+' · '+label)}</small></div></div>
        ${row('Beneficio',rates)}${row('Vigencia',[D(p.startDate)||'?',D(p.endDate)||'?'].join(' – '),
            (p.days||[]).map(day=>daysShort[day]).filter(Boolean).join(' · '))}
        ${options || '<p class="muted">Sin medio elegible registrado.</p>'}
        <details><summary>Condiciones y fuente</summary>
        ${[p.description,p.conditions,p.financingConditions,p.verificationNotes].filter(Boolean).map(x=>`<p>${esc(x)}</p>`).join('')}
        ${p.merchants?.length?`<p>Comercios: ${esc(p.merchants.join(' · '))}</p>`:''}
        ${p.branches?.length?`<p>Sucursales: ${esc(p.branches.join(' · '))}</p>`:''}
        ${Object.entries(p.branchDirectory||{}).map(([name,branches])=>`<p>${esc(name)}: ${esc(branches.join(' · '))}</p>`).join('')}
        ${P.missing(p).length?`<p class="bad">Por verificar: ${esc(P.missing(p).join(', '))}</p>`:''}
        <small>${esc(typeof p.source==='string'?p.source:p.source?.name||'Fuente sin identificar')}${p.sourcePage?' · pág. '+esc(p.sourcePage):''}</small>
        <div class="actions">${btn('Editar','promo-edit',p.id)}${btn('Archivar','promo-onearchive',p.id)}</div></details></article>`;
}).join(''):'<p>Sin promociones para esta búsqueda.</p>');
h+=card('Seguimiento de reintegros',P.claims(s).filter(x=>x.expected||x.credited).map(x=>row(x.t.description||x.t.promotionId,M(x.credited)+' / '+M(x.expected),`${status(x.status)} · prevista ${x.t.expectedCreditDate||'sin dato'} · acreditaciones ${x.actualDates.join(', ')||'ninguna'}`)+btn('Actualizar estado','promo-claim',x.t.id)+btn('Acreditar reintegro','promo-refund',x.t.id)).join('')||'<p>Sin reintegros registrados.</p>');for(let [label,period] of [['Mes',d.slice(0,7)],['Año',d.slice(0,4)]]){let m=P.metrics(s,period);h+=card('Ahorro real · '+label,row('Descuentos directos',M(m.discounts))+row('Reintegros acreditados',M(m.credited))+row('Pendientes (no efectivo)',M(m.pending))+row('Intereses / comisiones / mantenimiento registrados',M(m.fees))+row('Beneficio neto',M(m.net))+['byBank','byCard','byCategory'].map(k=>`<details><summary>${{byBank:'Por banco',byCard:'Por tarjeta',byCategory:'Por categoría'}[k]}</summary>${Object.entries(m[k]).map(([n,v])=>row(instruments().find(c=>c.id===n)?.name||n,M(v.net))).join('')}</details>`).join(''))}return h}
async function action(a,id){let s=state(),d=day();if(a==='promo-import'){document.getElementById('promo-import-file').click();return}if(a==='promo-export'){download(JSON.stringify(P.exportCatalog(catalog),null,2),'promociones_v1.json','application/json');return}if(a==='promo-private-export'){download(JSON.stringify({schemaVersion:P.PRIVATE_CATALOG_SCHEMA,catalog},null,2),'respaldo-privado-promociones.json','application/json');return}if(a==='promo-history'){open('Historial de actualizaciones',catalog.history.map(x=>row(x.date,`${x.added} nuevas / ${x.modified} modificadas`,x.banks.join(', '))).join('')||'<p>Sin actualizaciones.</p>',async()=>true,'Cerrar');return}if(a==='promo-filter'){open('¿Dónde vas a comprar?',fld('merchant','Comercio','text',filters.merchant)+fld('branch','Sucursal','text',filters.branch)+select('range','Periodo',[['today','Hoy'],['tomorrow','Mañana'],['week','Próximos 7 días'],['month','Resto del mes'],['upcoming','Próximas'],['ending','Vencen en 3 días'],['all','Todas']])+select('bank','Banco',fieldOptions(list().map(p=>p.bank)))+select('category','Categoría',fieldOptions(list().map(p=>p.category)))+select('instrument','Tarjeta',[['','Todas'],...instruments().map(c=>[c.id,c.name])])+fld('min','Porcentaje mínimo','number',filters.min,'min="0" max="100"')+select('type','Tipo',[['','Todos'],['discount','Descuento'],['rebate','Reintegro'],['combined','Combinado']])+select('verification','Verificación',[['','Todas'],['verified','Verificadas'],['pending','Pendientes']],filters.verification||''),async f=>{filters=f;ctx.render();return true},'Buscar');for(let k of ['range','bank','category','instrument','type'])document.getElementById('f-'+k).value=filters[k];return}if(a==='promo-archive'||a==='promo-onearchive'){if(!confirm('¿Archivar sin borrar historial de usos?'))return;let x=structuredClone(catalog);let n=0;for(let p of x.promotions)if(a==='promo-onearchive'?p.id===id:p.endDate&&p.endDate<d&&p.status!=='archived'){p.status='archived';n++}x.history.push({date:d,banks:[],added:0,modified:n,archived:n});await set(x);return}if(a==='promo-debit'){ctx.editDebit();return}if(a==='promo-edit'){let p=find(id)||{id:E.uid(),bank:'',merchant:'',type:'rebate',percent:null,category:null,startDate:null,endDate:null,eligibleCards:null,eligibleBrands:null,eligibleLevels:null,branches:null,days:null,hours:null,paymentMethod:null,wallets:null,minimumPurchase:null,perPurchaseCap:null,dailyCap:null,monthlyCap:null,totalCap:null,capScope:null,capGroupId:null,accumulationPeriodId:null,creditDays:null,expectedCreditDate:null,source:null,sourcePage:null,verification:'pending',status:'active'};open('Promoción manual',`<p>Ingresá los campos documentados. Los desconocidos quedan en null. Podés editar todos los campos en el JSON del registro.</p>`+fld('bank','Banco','text',p.bank,'required')+fld('merchant','Comercio','text',p.merchant,'required')+fld('percent','Porcentaje','number',p.percent,'min="0" max="100" step="0.01"')+select('type','Tipo',[['rebate','Reintegro'],['discount','Descuento'],['combined','Combinado']])+fld('start','Inicio','date',p.startDate)+fld('end','Fin','date',p.endDate)+`<label for="f-data">Condiciones completas (JSON editable)</label><textarea id="f-data" name="data" rows="14">${esc(JSON.stringify(p,null,2))}</textarea>`,async f=>{let z={...JSON.parse(f.data),id:p.id,bank:f.bank,merchant:f.merchant,percent:f.percent===''?null:Number(f.percent),type:f.type,startDate:f.start||null,endDate:f.end||null,updatedAt:d};await set(P.merge(catalog,{schemaVersion:P.SCHEMA,banks:[z.bank],sources:[],promotions:[z]},d));return true});document.getElementById('f-type').value=p.type;return}if(a==='promo-claim'){let t=s.transactions.find(t=>t.id===id);open('Estado del reintegro',select('status','Estado',[['estimated','Estimado'],['pending','Pendiente'],['review','En revisión'],['not_applied','No aplicado'],['expired','Vencido sin acreditar']])+fld('date','Fecha prevista','date',t.expectedCreditDate||''),async f=>{let x=structuredClone(s),z=x.transactions.find(t=>t.id===id);z.promotionClaimStatus=f.status;z.expectedCreditDate=f.date||null;await ctx.commit(x);return true});return}if(a==='promo-refund'){let t=s.transactions.find(t=>t.id===id);open('Acreditar reintegro',fld('amount','Importe acreditado','number','','required min="1" step="1"')+fld('date','Fecha efectiva','date',d,'required')+select('destination','Destino',t.cardId?[['bank','Cuenta bancaria'],['card','Tarjeta']]:[['bank','Cuenta bancaria']])+select('account','Cuenta',s.accounts.map(x=>[x.id,x.name])),async f=>{if(f.date>d)throw Error('Fecha futura');let x=structuredClone(s);E.addMovement(x,{type:'income',amount:Number(f.amount),date:f.date,accountId:f.account,purchaseId:t.id,cardId:t.cardId,cardAction:t.cardId?'refund':undefined,promoAction:'refund',refundDestination:f.destination,description:'Reintegro acreditado · '+t.description});await ctx.commit(x);return true});return}}
async function importFile(file) {
    const raw = JSON.parse(await file.text());
    if (raw?.schemaVersion === P.PRIVATE_CATALOG_SCHEMA) {
        const next = P.restorePrivateCatalog(raw, state().accounts);
        open('Restaurar respaldo privado de promociones',
            '<p>Se sustituirán el catálogo, los instrumentos de débito y su historial local. Exportá una copia antes de confirmar. El libro financiero se conserva.</p>'
            +row('Promociones',next.promotions.length)+row('Instrumentos de débito',next.debitCards.length)
            +row('Actualizaciones',next.history.length),
            async () => { await set(next); return true; }, 'Restaurar catálogo');
        return;
    }
    const preview = P.preview(catalog,raw,day());
    const labels = {new:'Nuevas',modified:'Modificadas',unchanged:'Sin cambios',expired:'Vencidas',
        archived:'Archivadas',duplicates:'Posibles duplicados',unverified:'Por verificar'};
    open('Vista previa de importación',Object.entries(preview).map(([key,items]) =>
        row(labels[key],String(items.length),items.slice(0,8).map(item=>item.merchant).join(', '))).join('')
        +'<p>Se conservan el libro financiero y los bancos ausentes del archivo.</p>',
        async () => {
            if (preview.new.length || preview.modified.length) await set(P.merge(catalog,raw,day()));
            return true;
        }, 'Importar catálogo');
}
function paymentFields(){return select('modality','Modalidad',[['','Sin confirmar'],['physical','Tarjeta física'],['qr','QR'],['google_pay','Google Pay'],['apple_pay','Apple Pay'],['merchant_app','App del comercio'],['online','Online']])+select('processor','Procesadora',[['','Sin confirmar'],['bancard_infonet','Bancard / Infonet'],['dinelco','Dinelco'],['other','Otra']])+select('productKind','Producto / servicio',[['','Sin confirmar'],['medication','Medicamento'],['selected_product','Producto seleccionado'],['consultation','Consulta'],['diagnostic','Diagnóstico elegible']])+fld('actualCharge','Cargo real confirmado (beneficio hasta X%)','number','','min="0"')+fld('rebateBaseConfirmed','Base de reintegro confirmada, si corresponde','number','','min="0"')+fld('eligiblePurchaseAmount','Base del tope de compras confirmada','number','','min="0"')+select('conditionsConfirmed','¿Verificaste condiciones y exclusiones?',[['no','No / pendiente'],['yes','Sí']])} function paymentContext(f){let num=k=>f[k]===''||f[k]==null?undefined:Number(f[k]);return {modality:f.modality,processor:f.processor,productKind:f.productKind,actualCharge:num('actualCharge'),rebateBaseConfirmed:num('rebateBaseConfirmed'),eligiblePurchaseAmount:num('eligiblePurchaseAmount'),conditionsConfirmed:f.conditionsConfirmed==='yes'}} return {paymentFields,paymentContext,init,view,action,importFile,opts,find,instruments,debitOptions,instFor,list,saveDebit,canUseDebit,revisionGuard,moveDebitProfile,addDemoDebitProfiles};}
