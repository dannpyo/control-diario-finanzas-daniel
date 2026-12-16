import {categories,categoryLabel,classify,dateFilters,estimatePromotion,instrumentKey,searchCatalog,sortPromotions,nextDate,compatibility} from './promo-search.mjs';
import {displayDates as D, icon, labelStatus as status} from './ui.mjs';
import * as P from './promotions.mjs';import * as E from './engine.mjs';
import * as B from './memberships.mjs';
import {createMemberUI,membershipQuote} from './member-ui.mjs';
export function createPromoUI(ctx){
    const emptyFilters={range:'all',onDate:'',provider:'',query:'',bank:'',category:'',subcategory:'',merchant:'',branch:'',
        card:'',min:'',type:'',verification:'',validity:'',onlyMine:false,sort:'next'};
    let catalog=P.empty(),revision,filters={...emptyFilters,range:'today'};
    let purchase,cachedPurchase,cachedBook,cachedCatalog;
    const estimates=new Map();
    const {esc,M,btn,row,card,fld,select,open,snapshot,save,download}=ctx;
    const state=()=>ctx.state(),day=()=>ctx.day();
    const set=async(c,options)=>{revision=await save(c,'promotions-catalog-v1',revision,options);catalog=c;ctx.render()};
    const members=createMemberUI({...ctx,get:()=>catalog,set,day});
    const providerName=p=>B.providerName(catalog,p);
    const instruments=()=>[...state().cards.map(c=>({...c,method:'credit'})),...(catalog.debitCards||[]).map(c=>({...c,method:'debit'}))];
    const list=()=>catalog.promotions;
    const find=id=>list().find(p=>p.id===id);
    const opts=()=>list().filter(p=>p.status!=='archived'&&!B.memberOffer(p)).map(p=>[p.id,`${p.merchant} · ${p.bank} · ${rateLabel(p)}${p.verification!=='verified'?' · pendiente':''}`]);
    const canUseDebit=c=>c?.method==='debit'&&state().accounts.some(a=>a.id===c.accountId&&!a.archived);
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
const typeLabels={combined:'Descuento y reintegro',discount:'Descuento',rebate:'Reintegro'};
const orderOptions=[
    ['next','Próxima fecha disponible'],['rate','Mayor porcentaje informado'],['saving','Mayor ahorro estimado'],
    ['end','Próximas a vencer'],['merchant','Comercio'],['bank','Banco']
];
const daysShort=['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
const modes={physical:'Física',qr:'QR',google_pay:'Google Pay',apple_pay:'Apple Pay',merchant_app:'App del comercio',online:'En línea'};
const chooser=(key,label,options)=>select(key,label,options,filters[key])
    .replace(`for="f-${key}"`,`for="promo-${key}-filter"`).replace(`id="f-${key}"`,`id="promo-${key}-filter"`)
    .replace('<select ',`<select data-promo-filter="${key}" `);

function dateControls(){
    return dateFilters.slice(0,5).map(([key,label])=>`<button type="button" data-act="promo-range" data-id="${key}"
        aria-pressed="${!filters.onDate&&filters.range===key}">${label}</button>`).join('');
}

function categoryControls(result){
    const entries=[{id:'all',label:'Todas',glyph:'tags',color:'emerald'},...categories];
    return entries.map(({id,label,glyph,color})=>`<button type="button" data-act="promo-category" data-id="${id}"
        aria-pressed="${id===(filters.category||'all')}" class="promo-category tone-${color}">
        <span class="promo-category-icon">${icon(glyph)}</span>
        <span>${esc(label)}</span><b>${result.counts[id]}</b></button>`).join('');
}

function subcategoryControl(result){
    if (!filters.category&&!filters.subcategory)return '';
    const options=[['','Todas las subcategorías'],...result.subcategories];
    if (filters.subcategory&&!options.some(([value])=>value===filters.subcategory)) {
        options.push([filters.subcategory,filters.subcategory]);
    }
    return chooser('subcategory','Subcategoría',options);
}

function rateLabel(p){
    const rebate=p.rateByModality?Object.entries(p.rateByModality).map(([key,value])=>(modes[key]||key)+' '+value+' %').join(' · '):
        p.percent!=null?p.percent+' %':p.fixedAmount!=null?M(p.fixedAmount):
        p.maxAdvertisedPercent!=null?'Hasta '+p.maxAdvertisedPercent+' % anunciado':'Por verificar';
    if(p.type!=='combined')return rebate;
    const direct=p.directMaxPercent!=null?'Hasta '+p.directMaxPercent+' %':p.directPercent!=null?p.directPercent+' %':'Por confirmar';
    return `Descuento ${direct} · Reintegro ${rebate}`;
}

function dateLabel(p){
    return [p.startDate,p.endDate].some(Boolean)?(D(p.startDate)||'Sin inicio')+' – '+(D(p.endDate)||'Sin fin'):'Vigencia por confirmar';
}

function promotionStatus(p,d){
    if(p.status==='archived'||p.status==='inactive')return 'Archivada';
    if(p.endDate&&p.endDate<d)return 'Vencida';
    return p.verification==='verified'?'Verificada':'Por verificar';
}

function eligibilityLabel(item){
    if(B.memberOffer(item.promotion))return 'Membresía · '+providerName(item.promotion);
    const known=item.contacts.filter(c=>c.status==='confirmed');
    if (known.length) return known.map(c=>c.card.name).join(' · ');
    if (item.contacts.length) return 'Elegibilidad por verificar';
    return {credit:'Crédito',debit:'Débito',both:'Crédito o débito',cash:'Efectivo',transfer:'Transferencia'}[item.promotion.paymentMethod]
        ||'Medio por verificar';
}

function capLabel(item){
    const {promotion:p,next,contacts}=item;
    if(B.memberOffer(p))return p.perPurchaseCap!=null?'Tope por compra '+M(p.perPurchaseCap):p.noCapsConfirmed?'Sin tope documentado':'Tope por confirmar';
    if(!p.capScope)return 'Tope por confirmar';
    const limits=contacts.filter(({status})=>status==='confirmed').map(({card})=>
        P.quote(state(),p,card,{amount:1,date:next||day()}).remaining).filter(value=>value!==null);
    if(limits.length===1)return 'Tope disponible '+M(limits[0]);
    if(limits.length>1)return 'Topes por tarjeta en el detalle';
    return 'Tope por confirmar';
}

function resultCard(item){
    const p=item.promotion,d=day();
    return `<article class="promo-result">
        <button type="button" class="promo-result-trigger" data-act="promo-detail" data-id="${esc(p.id)}">
            <span class="promo-result-head"><span class="tile-icon">${icon('tags')}</span><span>
                <strong>${esc(p.merchant)}</strong><small>${esc(categoryLabel(item.category))}${item.subcategory?' · '+esc(item.subcategory):''}</small>
            </span><span class="promo-bank">${icon('bank')} ${esc(providerName(p))}</span></span>
            <span class="promo-result-meta"><b>${esc(rateLabel(p))}</b><small>${esc(typeLabels[p.type])} · ${promotionStatus(p,d)}</small></span>
            <span class="promo-result-meta"><small>${esc(eligibilityLabel(item))}</small><small>${esc(capLabel(item))}</small></span>
            <span class="promo-result-meta"><small>${item.next?'Próxima fecha '+D(item.next):'Sin fecha disponible'} · ${esc(dateLabel(p))}</small></span>
        </button>
    </article>`;
}

function savingsAndComparisons(result){
    const scores=new Map(), perCard=new Map();
    if(!purchase)return {scores,perCard};
    if(purchase!==cachedPurchase || catalog!==cachedCatalog || state()!==cachedBook){
        estimates.clear();
        cachedPurchase=purchase;cachedCatalog=catalog;cachedBook=state();
    }
    for(const item of result.items){
        const p=item.promotion;
        if(B.memberOffer(p)){
            const result=membershipQuote(catalog,p,purchase);
            perCard.set('member:'+p.id,{p,result});
            if(!result.warning)scores.set(p.id,result.direct);
            continue;
        }
        for(const {card} of item.contacts){
            const key=instrumentKey(card);
            if(filters.card&&key!==filters.card)continue;
            const cacheKey=JSON.stringify([p.id,key,day()]);
            if(!estimates.has(cacheKey))estimates.set(cacheKey,estimatePromotion(state(),p,card,purchase,day()));
            const option={...estimates.get(cacheKey),card,p};
            const score=option.quote&&!option.conditions.length?option.quote.benefit:-1;
            if(score>=0)scores.set(p.id,Math.max(scores.get(p.id)??-1,score));
            const old=perCard.get(key);
            const weight=estimate=>estimate?.quote?(estimate.conditions.length?-1:estimate.quote.benefit):-2;
            if(!old||weight(option)>weight(old))perCard.set(key,option);
        }
    }
    return {scores,perCard};
}

function comparisonContent(best){
    if(!purchase)return '<p>Ingresá un importe para comparar las membresías y tarjetas registradas con la categoría o el comercio que estés viendo.</p>';
    const instrumentsToShow=instruments().filter(c=>!filters.card||instrumentKey(c)===filters.card);
    return row('Importe original',M(purchase.amount),'Compra prevista '+D(purchase.date))
        +'<p class="muted">El comparador evalúa el cargo completo antes de acreditar reintegros.</p>'
        +[...best.values()].filter(option=>B.memberOffer(option.p)).map(({p,result})=>
            row(providerName(p)+' · '+p.merchant,result.warning||M(result.direct),
                result.warning?'Descuento de socio pendiente':'Descuento de socio · costo neto '+M(result.net))
            +row('Acumulación',B.stackingLabel(p))).join('')
        +(instrumentsToShow.length?instrumentsToShow.map(c=>{
            const option=best.get(instrumentKey(c));
            const quote=option?.quote;
            const body=option?row('Comercio',option.p.merchant)
                +row('Disponibilidad',option.availability)
                +(quote?row('Descuento directo',M(quote.direct))+row('Reintegro estimado',M(quote.rebate))
                    +row('Costo neto estimado',M(quote.final))+row('Tope restante',quote.remaining==null?'Sin tope informado':M(quote.remaining))
                    +(quote.purchaseRemaining==null?'':row('Tope restante de compras',M(quote.purchaseRemaining)))
                    +row('Reserva necesaria',M(option.reserve)):'<p>Ahorro pendiente de datos de elegibilidad.</p>')
                +option.conditions.map(w=>`<p class="muted">${esc(w)}</p>`).join('')
                :'<p>Sin promociones compatibles con estos filtros.</p>';
            return `<article class="entry promo-comparison"><h3>${esc(c.name)}</h3>${body}</article>`;
        }).join(''):best.size?'':'<p>Sin instrumentos compatibles para comparar.</p>');
}

function filterCount(result) {
    const total=result.items.length;
    return total===1?'1 promoción':total+' promociones';
}

function fullResults(result,scores){
    return sortPromotions(result.items,filters.sort,scores).map(resultCard).join('')||'<p>Sin promociones para estos filtros.</p>';
}

function advancedSummary(){
    const selected=[];
    if (filters.range==='upcoming'||filters.range==='ending') selected.push(dateFilters.find(([key])=>key===filters.range)?.[1]);
    if (filters.merchant) selected.push('Comercio '+filters.merchant);
    if (filters.branch) selected.push('Sucursal '+filters.branch);
    if (filters.min) selected.push(filters.min+' % mínimo');
    if (filters.type) selected.push(typeLabels[filters.type]);
    if (filters.verification) selected.push(filters.verification==='verified'?'Verificadas':'Por verificar');
    if (filters.validity) selected.push({active:'Vigentes',future:'Futuras',expired:'Vencidas',archived:'Archivadas'}[filters.validity]);
    return selected.filter(Boolean).join(' · ');
}

const orderHint=()=>filters.sort==='saving'&&!purchase?'Ingresá un importe en el comparador para ordenar por ahorro.':'';

function refresh(){
    const root=document.getElementById('promo-search-panel');
    if(!root)return;
    const updates = document.getElementById('promo-results');
    const result=searchCatalog(list(),instruments(),filters,day(),catalog.categoryOverrides,catalog);
    const {scores,perCard}=savingsAndComparisons(result);
    const focused=document.activeElement;
    const categoryFocus=focused?.dataset.act==='promo-category'?focused.dataset.id:null;
    const rangeFocus=focused?.dataset.act==='promo-range'?focused.dataset.id:null;
    const subFocus=focused?.dataset.promoFilter==='subcategory';
    root.querySelector('#promo-date-buttons').innerHTML=dateControls();
    root.querySelector('#promo-category-grid').innerHTML=categoryControls(result);
    root.querySelector('#promo-subfilters').innerHTML=subcategoryControl(result);
    root.querySelector('#promo-count').textContent=filterCount(result);
    root.querySelector('#promo-advanced-summary').textContent=advancedSummary();
    root.querySelector('#promo-order-hint').textContent=orderHint();
    for(const control of root.querySelectorAll('[data-promo-filter]')){
        if(control.type==='checkbox')control.checked=!!filters[control.dataset.promoFilter];
        else if(control.value!==(filters[control.dataset.promoFilter]||''))control.value=filters[control.dataset.promoFilter]||'';
    }
    updates.innerHTML=fullResults(result,scores);
    document.getElementById('promo-comparison').innerHTML=comparisonContent(perCard);
    const buttons=root.querySelectorAll('[data-act="promo-category"],[data-act="promo-range"]');
    if(categoryFocus||rangeFocus)[...buttons].find(b=>b.dataset.id===(categoryFocus||rangeFocus))?.focus({preventScroll:true});
    if(subFocus)root.querySelector('[data-promo-filter="subcategory"]')?.focus({preventScroll:true});
}

function changeFilter(event){
    const control=event.target;
    const key=control?.dataset?.promoFilter;
    if(!key||!control.closest('#promo-search-panel'))return;
    if(event.type==='input'&&key!=='query'||event.type==='change'&&key==='query')return;
    filters[key]=control.type==='checkbox'?control.checked:control.value;
    if(key==='onDate'&&filters.onDate)filters.range='all';
    refresh();
}
document.addEventListener('input',changeFilter);
document.addEventListener('change',changeFilter);

function view(){
    const s=state(),d=day();
    const result=searchCatalog(list(),instruments(),filters,d,catalog.categoryOverrides,catalog);
    const {scores,perCard}=savingsAndComparisons(result);
    let h=card('Promociones y beneficios',`<div id="promo-search-panel">
        <label for="promo-query">Buscar promociones</label>
        <input id="promo-query" type="search" data-promo-filter="query" value="${esc(filters.query)}"
            placeholder="Comercio, banco, producto o sucursal" autocomplete="off">
        <div class="chips promo-date-buttons" id="promo-date-buttons" role="group" aria-label="Fecha de compra">${dateControls()}</div>
        <div class="promo-select-grid">
            <div><label for="promo-date-filter">Día específico</label><input type="date" id="promo-date-filter" data-promo-filter="onDate" value="${esc(filters.onDate)}"></div>
            <div>${chooser('provider','Proveedor',[['','Todos'],...B.providers(catalog).map(p=>[p.id,p.name]),...fieldOptions(list().filter(p=>!p.providerId).map(p=>p.bank)).slice(1).map(([bank])=>['bank:'+P.norm(bank),bank])])}</div>
            <div>${chooser('bank','Banco',fieldOptions(list().map(p=>p.bank)))}</div>
            <div>${chooser('card','Tarjeta',[['','Todas'],...instruments().map(c=>[instrumentKey(c),c.name])])}</div>
        </div>
        <div class="actions promo-actions"><label class="promo-switch"><input type="checkbox" data-promo-filter="onlyMine"
            ${filters.onlyMine?'checked':''}> Solo mis tarjetas</label>
            ${btn('Filtros avanzados','promo-filter')}${btn('Limpiar filtros','promo-clear')}</div>
        <p id="promo-advanced-summary" class="muted promo-note">${esc(advancedSummary())}</p>
        <details class="promo-categories" open><summary>Categorías</summary><div id="promo-category-grid" class="promo-category-grid">
            ${categoryControls(result)}</div></details>
        <div id="promo-subfilters">${subcategoryControl(result)}</div>
        <div class="promo-results-toolbar">
            <div>${chooser('sort','Ordenar',orderOptions)}</div>
            <p id="promo-count" role="status">${filterCount(result)}</p>
        </div><p id="promo-order-hint" class="muted promo-note">${orderHint()}</p>
    </div>`);
    h+=card('Resultados',`<div id="promo-results" class="promo-result-grid">${fullResults(result,scores)}</div>`);
    h+=card('Comparador de tarjetas y membresías',`<div class="actions promo-actions">
        ${btn(purchase?'Cambiar importe y condiciones':'Ingresar importe','promo-compare','','primary')}
        ${btn('Simulador de compra completo','simulate')}</div>
        <div id="promo-comparison">${comparisonContent(perCard)}</div>`);
    h+=members.panel()+followUp(s,d);
    h+=`<details class="card disclosure" id="promo-admin"><summary>Administración del catálogo</summary>
        <div class="actions promo-actions">${btn('Importar promociones JSON','promo-import')}${btn('Exportar catálogo','promo-export')}
        ${btn('Promoción manual','promo-edit')}${btn('Tarjetas de débito','promo-debit')}
        ${btn('Archivar vencidas','promo-archive')}${btn('Historial','promo-history')}</div>
        <details><summary>Respaldo privado de promociones</summary>
        <p>Incluye el catálogo, las tarjetas de débito locales, las membresías, los descuentos obtenidos, las cuotas pagadas, las clasificaciones manuales y el historial.</p>
        ${btn('Exportar respaldo privado de promociones','promo-private-export')}
        ${btn('Restaurar respaldo privado de promociones','promo-import')}</details></details>`;
    return h;
}

function followUp(s,d){
    const claims=P.claims(s).filter(x=>x.expected||x.credited);
    let h=card('Seguimiento de reintegros',claims.map(x=>
        row(x.t.description||x.t.promotionId,M(x.credited)+' / '+M(x.expected),
            `${status(x.status)} · prevista ${x.t.expectedCreditDate||'sin dato'} · acreditaciones ${x.actualDates.join(', ')||'ninguna'}`)
        +(x.expected>x.credited&&x.t.expectedCreditDate&&x.t.expectedCreditDate<d&&!['not_applied','expired'].includes(x.status)
            ?'<p class="bad">Reintegro fuera de plazo</p>':'')
        +btn('Actualizar estado','promo-claim',x.t.id)+btn('Acreditar reintegro','promo-refund',x.t.id)).join('')
        ||'<p>Sin reintegros registrados.</p>');
    for(const [label,period] of [['Mensual',d.slice(0,7)],['Anual',d.slice(0,4)]]){
        const m=P.metrics(s,period), socio=B.memberSavings(catalog,period);
        h+=card('Ahorro '+label, row('Descuentos directos',M(m.discounts))+row('Reintegros acreditados',M(m.credited))
            +row('Pendientes',M(m.pending))+row('Cargos registrados',M(m.fees))+row('Beneficio neto bancario',M(m.net))+row('Descuentos de socio obtenidos',M(socio.discounts))+row('Cuotas sociales pagadas',M(socio.fees))+row('Ahorro neto de membresías',M(socio.net))+row('Ahorro neto total',M(m.net+socio.net))
            +[['byBank','Por banco'],['byCard','Por tarjeta'],['byCategory','Por categoría']].map(([k,title])=>
                `<details><summary>${title}</summary>${Object.entries(m[k]).map(([n,v])=>
                    row(instruments().find(c=>c.id===n)?.name||n,M(v.net))).join('')}</details>`).join(''));
    }
    return h;
}

function details(id){
    const p=find(id);
    if(!p)throw Error('Promoción no encontrada');
    const classification=classify(p,catalog.categoryOverrides);
    const item={promotion:p,next:nextDate(p,day()),contacts:instruments().map(card=>({card,status:compatibility(p,card)})).filter(c=>c.status)};
    const formatted=(value)=>Array.isArray(value)?value.join(' · '):value;
    const text=(title,value)=>{
        const content=formatted(value);
        return content?`<p><b>${title}</b> ${esc(content)}</p>`:'';
    };
    const known=item.contacts.map(({card,status})=>{
        const quote=P.quote(state(),p,card,{amount:1,date:item.next||day()});
        const cap=quote.remaining!=null&&status==='confirmed'&&p.capScope?M(quote.remaining):'Tope por confirmar';
        return row(card.name,cap,status==='confirmed'?'Compatibilidad documental':'Elegibilidad por verificar');
    }).join('');
    open(p.merchant,row(providerName(p),rateLabel(p),typeLabels[p.type]+' · '+promotionStatus(p,day()))
        +row('Categoría',categoryLabel(classification.category),classification.subcategory)
        +text('Categoría original',p.category)+row('Vigencia',dateLabel(p),(p.days||[]).map(d=>daysShort[d]).join(' · '))
        +text('Comercios',p.merchants)+text('Sucursales',p.branches)
        +Object.entries(p.branchDirectory||{}).map(([merchant,branches])=>text(esc(merchant),branches)).join('')
        +text('Descripción',p.description)+text('Condiciones',p.conditions)+text('Exclusiones',p.exclusions)
        +row('Acumulación',B.stackingLabel(p))+text('Financiación',p.financingConditions)+text('Acumulación',p.stackingConditions)
        +text('Modalidades',p.modalities?.map(x=>modes[x]||x))+text('Procesadoras',p.processors)+text('Billeteras',p.wallets)
        +text('Categorías de socio',p.memberCategories)+text('Tarjetas requeridas',p.eligibleCards)+text('Marcas requeridas',p.eligibleBrands)+text('Niveles requeridos',p.eligibleLevels)
        +text('Producto o servicio',p.productKind||p.product)+text('Horario',typeof p.hours==='object'&&p.hours?.start?`${p.hours.start} – ${p.hours.end}`:p.hours)
        +text('Válida en fechas',p.eligibleDates?.map(D))+text('Fechas excluidas',p.excludedDates?.map(D))
        +text('Compra mínima',p.minimumPurchase!=null?M(p.minimumPurchase):'')
        +text('Topes',[['Por compra',p.perPurchaseCap],['Diario',p.dailyCap],['Mensual',p.monthlyCap],
            ['Total',p.totalCap],['Compras mensuales',p.monthlyPurchaseCap]].filter(([,n])=>n!=null).map(([label,n])=>label+' '+M(n)).join(' · '))
        +text('Notas de verificación',p.verificationNotes)+text('Por verificar',P.missing(p))
        +text('Fuente',typeof p.source==='string'?p.source:[p.source?.name,p.source?.url,p.source?.page].filter(Boolean).join(' · '))
        +text('Página',p.sourcePage)+known
        +`<div class="actions promo-actions">${btn('Comparar compra','promo-compare',p.id)}
            ${btn('Corregir clasificación','promo-classify',p.id)}${B.memberOffer(p)?btn('Registrar descuento obtenido','promo-member-discount',p.id)+btn('Editar beneficio','promo-member-offer',p.id):btn('Editar','promo-edit',p.id)}
            ${p.status==='archived'?'':btn('Archivar','promo-onearchive',p.id)}</div>`,async()=>true,'Cerrar');
}

function editClassification(id){
    const p=find(id);
    if(!p)throw Error('Promoción no encontrada');
    const override=catalog.categoryOverrides && Object.hasOwn(catalog.categoryOverrides,id)?catalog.categoryOverrides[id]:null;
    open('Clasificación de promoción',row(p.merchant,categoryLabel(classify(p).category),'Clasificación automática')
        +select('classification','Categoría',[['','Automática'],...categories.map(c=>[c.id,c.label])],override?.category||'')
        +fld('subcategory','Subcategoría','text',override?.subcategory||''),async f=>{
        const next=structuredClone(catalog);
        next.categoryOverrides={...next.categoryOverrides};
        if(f.classification)next.categoryOverrides={...next.categoryOverrides,[id]:{category:f.classification,subcategory:f.subcategory.trim()}};
        else delete next.categoryOverrides[id];
        await set(next);return true;
    });
}

function advancedFilters(){
    open('Filtros avanzados',fld('merchant','Comercio','text',filters.merchant)
        +fld('branch','Sucursal','text',filters.branch)+select('range','Periodo',dateFilters,filters.range)
        +fld('min','Porcentaje mínimo','number',filters.min,'min="0" max="100" step="any"')
        +select('type','Beneficio',[['','Todos'],...Object.entries(typeLabels)],filters.type)
        +select('verification','Verificación',[['','Todas'],['verified','Verificadas'],['pending','Pendientes']],filters.verification)
        +select('validity','Vigencia',[['','Todas'],['active','Vigentes'],['future','Futuras'],['expired','Vencidas'],['archived','Archivadas']],filters.validity),
        async f=>{if(f.range!==filters.range)filters.onDate='';filters={...filters,...f};refresh();return true;},'Buscar');
}

function compare(id){
    const p=id?find(id):null;
    const before=purchase||{};
    const s=state(),d=day();
    const accounts=s.accounts.filter(a=>!a.archived);
    const budgets=E.overview(s,d).budgets;
    open('Comparar tarjetas y membresías',fld('amount','Importe original','number',before.amount||'','required min="1" step="1"')
        +fld('date','Fecha de compra','date',before.date||d,`required min="${esc(d)}"`)
        +fld('merchant','Comercio exacto, si corresponde','text',p&&!p.merchants?.length?p.merchant:before.merchant||'')
        +fld('branch','Sucursal','text',before.branch||filters.branch)+fld('time','Hora prevista','time',before.time||'')
        +fld('wallet','Billetera','text',before.wallet||'')
        +select('account','Cuenta para respaldo',[['','Saldo consolidado'],...accounts.map(a=>[a.id,a.alias||a.name])],before.accountId||'')
        +select('budget','Presupuesto',[['','Sin asignar'],...budgets.map(b=>[b.id,b.name])],before.budgetId||'')
        +paymentFields(before),async f=>{
        purchase={...paymentContext(f),amount:Number(f.amount),date:f.date,merchant:f.merchant,branch:f.branch,
            time:f.time,wallet:f.wallet,accountId:f.account||undefined,budgetId:f.budget||undefined};
        if(p){
            const normalized=classify(p,catalog.categoryOverrides);
            filters={...emptyFilters,category:normalized.category,merchant:p.merchant};
        }
        refresh();
        document.getElementById('promo-comparison')?.scrollIntoView({block:'nearest'});
        return true;
    },'Comparar');
}
async function action(a,id){let s=state(),d=day();if(a==='promo-import'){document.getElementById('promo-import-file').click();return}if(a==='promo-export'){const publicCatalog=P.exportCatalog(catalog);download(JSON.stringify(publicCatalog,null,2),'promociones_v1.json','application/json');return}if(a==='promo-private-export'){download(JSON.stringify({schemaVersion:P.PRIVATE_CATALOG_SCHEMA,catalog},null,2),'respaldo-privado-promociones.json','application/json');return}if(a==='promo-history'){open('Historial de actualizaciones',catalog.history.map(x=>row(x.date,`${x.added} nuevas / ${x.modified} modificadas`,x.banks.join(', '))).join('')||'<p>Sin actualizaciones.</p>',async()=>true,'Cerrar');return}if(a==='promo-filter'){advancedFilters();return}
if(a==='promo-member-edit'){members.edit(id);return}
if(a==='promo-member-offer'){members.offer(id);return}
if(a==='promo-member-discount'||a==='promo-member-fee'){members.record(id,a==='promo-member-fee'?'fee':'discount');return}
if(a==='promo-clear'){filters={...emptyFilters};refresh();return}
if(a==='promo-range'){filters.range=id;filters.onDate='';refresh();return}
if(a==='promo-category'){filters.category=id==='all'?'':id;filters.subcategory='';refresh();return}
if(a==='promo-detail'){details(id);return}
if(a==='promo-classify'){editClassification(id);return}
if(a==='promo-compare'){compare(id);return}
if(a==='promo-archive'||a==='promo-onearchive'){if(!confirm('¿Archivar sin borrar historial de usos?'))return;let x=structuredClone(catalog);let n=0;for(let p of x.promotions)if(a==='promo-onearchive'?p.id===id:p.endDate&&p.endDate<d&&p.status!=='archived'){p.status='archived';n++}x.history.push({date:d,banks:[],added:0,modified:n,archived:n});await set(x);if(a==='promo-onearchive')document.getElementById('modal')?.close();return}if(a==='promo-debit'){ctx.editDebit();return}if(a==='promo-edit'){let p=find(id)||{id:E.uid(),bank:'',merchant:'',type:'rebate',percent:null,category:null,startDate:null,endDate:null,eligibleCards:null,eligibleBrands:null,eligibleLevels:null,branches:null,days:null,hours:null,paymentMethod:null,wallets:null,minimumPurchase:null,perPurchaseCap:null,dailyCap:null,monthlyCap:null,totalCap:null,capScope:null,capGroupId:null,accumulationPeriodId:null,creditDays:null,expectedCreditDate:null,source:null,sourcePage:null,verification:'pending',status:'active'};open('Promoción manual',`<p>Ingresá los campos documentados. Los desconocidos quedan en null. Podés editar todos los campos en el JSON del registro.</p>`+fld('bank','Banco','text',p.bank,'required')+fld('merchant','Comercio','text',p.merchant,'required')+fld('percent','Porcentaje','number',p.percent,'min="0" max="100" step="0.01"')+select('type','Tipo',[['rebate','Reintegro'],['discount','Descuento'],['combined','Combinado']])+select('stacking','Acumulación',Object.entries(B.stackingLabels),p.stacking||'unknown')+fld('start','Inicio','date',p.startDate)+fld('end','Fin','date',p.endDate)+`<label for="f-data">Condiciones completas (JSON editable)</label><textarea id="f-data" name="data" rows="14">${esc(JSON.stringify(p,null,2))}</textarea>`,async f=>{let z={...JSON.parse(f.data),id:p.id,bank:f.bank,merchant:f.merchant,percent:f.percent===''?null:Number(f.percent),type:f.type,stacking:f.stacking,startDate:f.start||null,endDate:f.end||null,updatedAt:d};await set(P.merge(catalog,{schemaVersion:P.SCHEMA,banks:[z.bank],sources:[],promotions:[z]},d));return true});document.getElementById('f-type').value=p.type;return}if(a==='promo-claim'){let t=s.transactions.find(t=>t.id===id);open('Estado del reintegro',select('status','Estado',[['estimated','Estimado'],['pending','Pendiente'],['review','En revisión'],['not_applied','No aplicado'],['expired','Vencido sin acreditar']])+fld('date','Fecha prevista','date',t.expectedCreditDate||''),async f=>{let x=structuredClone(s),z=x.transactions.find(t=>t.id===id);z.promotionClaimStatus=f.status;z.expectedCreditDate=f.date||null;await ctx.commit(x);return true});return}if(a==='promo-refund'){let t=s.transactions.find(t=>t.id===id);open('Acreditar reintegro',fld('amount','Importe acreditado','number','','required min="1" step="1"')+fld('date','Fecha efectiva','date',d,'required')+select('destination','Destino',t.cardId?[['bank','Cuenta bancaria'],['card','Tarjeta']]:[['bank','Cuenta bancaria']])+select('account','Cuenta',s.accounts.map(x=>[x.id,x.name])),async f=>{if(f.date>d)throw Error('Fecha futura');let x=structuredClone(s);E.addMovement(x,{type:'income',amount:Number(f.amount),date:f.date,accountId:f.account,purchaseId:t.id,cardId:t.cardId,cardAction:t.cardId?'refund':undefined,promoAction:'refund',refundDestination:f.destination,description:'Reintegro acreditado · '+t.description});await ctx.commit(x);return true});return}}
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
        +(raw.providers?.length?row('Proveedores incluidos',raw.providers.length,raw.providers.map(v=>v.name).join(' · ')):'')
        +'<p>Se conservan el libro financiero y los bancos ausentes del archivo.</p>',
        async () => {
            const next=P.merge(catalog,raw,day());
            if(JSON.stringify(next)!==JSON.stringify(catalog))await set(next);
            return true;
        }, 'Importar catálogo');
}
function paymentFields(values={}){return select('modality','Modalidad',[['','Sin confirmar'],['physical','Tarjeta física'],['qr','QR'],['google_pay','Google Pay'],['apple_pay','Apple Pay'],['merchant_app','App del comercio'],['online','Online']],values.modality)+select('processor','Procesadora',[['','Sin confirmar'],['bancard_infonet','Bancard / Infonet'],['dinelco','Dinelco'],['other','Otra']],values.processor)+select('productKind','Producto / servicio',[['','Sin confirmar'],['medication','Medicamento'],['selected_product','Producto seleccionado'],['consultation','Consulta'],['diagnostic','Diagnóstico elegible']],values.productKind)+fld('actualCharge','Cargo real confirmado (beneficio hasta X%)','number',values.actualCharge??'','min="0"')+fld('rebateBaseConfirmed','Base de reintegro confirmada, si corresponde','number',values.rebateBaseConfirmed??'','min="0"')+fld('eligiblePurchaseAmount','Base del tope de compras confirmada','number',values.eligiblePurchaseAmount??'','min="0"')+select('conditionsConfirmed','¿Verificaste condiciones y exclusiones?',[['no','No / pendiente'],['yes','Sí']],values.conditionsConfirmed?'yes':'no')} function paymentContext(f){let num=k=>f[k]===''||f[k]==null?undefined:Number(f[k]);return {modality:f.modality,processor:f.processor,productKind:f.productKind,actualCharge:num('actualCharge'),rebateBaseConfirmed:num('rebateBaseConfirmed'),eligiblePurchaseAmount:num('eligiblePurchaseAmount'),conditionsConfirmed:f.conditionsConfirmed==='yes'}} return {memberCalendar:members.calendar,paymentFields,paymentContext,init,view,action,importFile,opts,find,instruments,debitOptions,instFor,list,saveDebit,canUseDebit,revisionGuard,moveDebitProfile,addDemoDebitProfiles};}
