import {budgetTypes,budgetType,budgetTransaction,isDaily,dailyPostings,budgetArchived,budgetDeletionBlocked} from './budget-policy.mjs';
import {prepareDailyReplan,spendingPosition} from './daily-budget.mjs';
import * as Plan from './planning.mjs';
import {planningUI} from './planning-ui.mjs';
import {reportUI} from './reports.mjs';
import * as P from './promotions.mjs';import {createPromoUI} from './promo-ui.mjs';
import * as E from './engine.mjs';import {read,save,snapshot} from './storage.mjs';
import * as F from './finance.mjs';
import {walletFace, cardTemplatesFor, cardText, lastDigits, readCardArt, debitProfile, debitActivity, assertUnusedCard} from './wallet.mjs';
import {createWorkspaceUI} from './workspace-ui.mjs';
import {icon, colors, displayDates as D, labelStatus as status} from './ui.mjs';

const $ = id => document.getElementById(id);
const esc = value => String(value??'').replace(/[&<>"']/g, ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const M = value => s?.settings.hideAmounts ? '•••• ₲' : E.money(value);
let showArchivedBudgets=false, projectionScenario='base', movementState='active', movementType='all';
const movementTypes=[['all','Todos los tipos'],['income','Ingresos'],['expense','Gastos'],['transfer','Transferencias'],
    ['purchase','Compras con tarjeta'],['payment','Liquidaciones']];
let s, revision, tab='Inicio', d, modalAction, submitting=false, projectionDays=30, selectedCard, selectedDebit, walletFilter='all';
const tabs = [['Inicio','Inicio','home'],['Movimientos','Movimientos','activity'],
    ['Obligaciones','Obligaciones','calendar'],['Tarjetas','Tarjetas','card'],['Más','Más','more']];
const date = () => E.today()<s.metadata.cutoffDate?s.metadata.cutoffDate:E.today();
const actionIcons = {income:'plus',expense:'minus',transfer:'transfer',pay:'check','account-edit':'edit',
    'tx-edit':'edit',cardrefund:'plus',cardstatement:'calendar',cardfee:'minus',cardedit:'edit','account-reconcile':'check',export:'download'};
const btn = (label,act,id='',cls='') => `<button type="button" class="${cls}" data-act="${act}" data-id="${esc(id)}">${actionIcons[act]?icon(actionIcons[act]):''}${esc(label)}</button>`;
const row = (name,value,sub='') => `<div class="row"><div>${esc(D(name))}${sub?`<br><small>${esc(D(sub))}</small>`:''}</div><div class="${typeof value==='string'&&value.includes('₲')&&!value.includes(' / ')?'num':'row-value'}">${esc(D(value))}</div></div>`;
const card = (title,body) => `<section class="card"><h2>${esc(title)}</h2>${body}</section>`;
const fld = (name,label,type='text',value='',extra='') => `<label for="f-${name}">${esc(label)}</label><input id="f-${name}" name="${name}" type="${type}" value="${esc(value)}" ${extra}>`;
const select = (name,label,options,selected) => `<label for="f-${name}">${esc(label)}</label><select id="f-${name}" name="${name}">${options.map(([value,label])=>
    `<option value="${esc(value)}"${value===selected?' selected':''}>${esc(D(label))}</option>`).join('')}</select>`;
const accounts = (including=[]) => F.orderedAccounts(s.accounts).filter(a=>!a.archived || including.includes(a.id))
    .map(a=>[a.id,`${F.accountLabel(a)} (${M(E.accountBalance(s,a.id))})`]);
const go = next => {tab=next;render();window.scrollTo(0,0);};
const section = (label,html) => `<details class="card disclosure"><summary>${esc(label)}</summary>${html}</details>`;
const summaryTile = (title,amount,help) => `<div class="summary-tile"><small>${esc(title)}</small><strong class="num">${M(amount)}</strong>${help?`<small>${esc(help)}</small>`:''}</div>`;

function spendingCard(){
    const x=spendingPosition(s,d);
    const untilPay=x.next&&x.through===x.liquidityHorizon;
    const total=value=>x.today.max==null?null:Math.max(0,Math.min(value,x.liquidity));
    const metric=(title,period,dates='')=>`<button type="button" data-act="spending-details" class="daily-metric daily-${period.tone}">
        <span>${title}</span>${dates?`<small>${esc(dates)}</small>`:''}
        <small class="daily-limit">Ideal <b>${period.ideal==null?'—':M(period.ideal)}</b></small>
        <small>${x.replan&&period===x.today?'Máximo adicional':'Máximo autorizado'}</small>
        <strong class="num">${period.max==null?'—':M(period.max)}</strong>
        <small>${esc(x.replan&&period.status==='Dentro del ideal'?'Dentro del plan replanificado':period.status)}</small></button>`;
    const horizon=untilPay?{...x.today,ideal:total(x.budgetIdeal),max:total(x.budgetMax)}:x.week;
    return '<section class="card daily-spending" aria-label="Gasto cotidiano">'
        +metric('Puedo gastar hoy',x.today)+metric(untilPay?'Hasta el próximo cobro':'Me queda esta semana',horizon,
            untilPay?D(x.through)+' · '+x.remainingDays+(x.remainingDays===1?' día':' días'):'')
        +(x.essential.daily?'<div class="daily-summary"><span>Esencial diario <b>'+M(x.essential.daily)+'</b></span>'
            +(x.essential.liquidityShortfall?'<strong class="bad">Déficit de esenciales '+M(x.essential.liquidityShortfall)+'</strong>':'')+'</div>':'')
        +(x.replan?'<div class="daily-summary">Gastado hoy <b>'+M(x.today.spent)+'</b></div>':'')
        +(x.original.max<0||x.original.ideal<0?'<div class="daily-summary bad" role="status">Exceso del presupuesto mensual original <b>'
            +M(x.original.max<0?-x.original.max:-x.original.ideal)+'</b> sobre el '+(x.original.max<0?'máximo':'ideal')+'</div>':'')
        +'</section>';
}
function spendingBreakdown(){
    const x=spendingPosition(s,d);
    const cash=value=>value==null?'Por revisar':M(value);
    const disclosure=(title,body,expanded=false)=>`<details class="spending-section"${expanded?' open':''}><summary>${esc(title)}</summary>${body}</details>`;
    const history=(s.planning?.dailyReplans||[]).slice().reverse().map(p=>row('Plan desde '+D(p.asOf),M(p.max),
        'Hasta '+D(p.through)+' · exceso original al confirmar '+M(p.original?.maxExcess||0)
        +(p.closed?' · exceso del plan al reemplazarlo '+M(p.closed.maxExcess):''))).join('');
    const nextDebts=x.plannedDebts.filter(p=>p.allocated>0&&p.date===x.next);
    const debtRow=p=>row(p.name,M(p.allocated),
        [p.source,p.due&&'Vence '+D(p.due),p.risk].filter(Boolean).join(' · '));
    return btn('Editar planificación cotidiana','daily-plan')+btn('Editar esencial diario','daily-essential')
        +(x.canReplan?btn('Replanificar hasta próximo cobro','daily-replan','','primary'):'')
        +disclosure('Presupuesto cotidiano',
            (x.review?'<p>Confirmá qué movimientos estaban incluidos al establecer el presupuesto restante.</p>':'')
            +row('Gastado hoy',M(x.today.spent))+row('Gastado esta semana',M(x.week.spent),'Desde '+D(x.monday))
            +row('Ideal restante hoy',cash(x.today.ideal))+row('Máximo restante hoy',cash(x.today.max),x.replan?'Importe adicional autorizado':'')
            +row('Ideal restante esta semana',cash(x.week.ideal))+row('Máximo restante esta semana',cash(x.week.max),'Hasta '+D(x.weekEnd))
            +row('Esencial diario',M(x.essential.daily),'Incluido en el máximo autorizado')
            +(x.essential.daily?row('Esencial disponible hoy',M(x.essential.available))
                +row('Déficit de liquidez para esenciales',M(x.essential.liquidityShortfall),M(x.essential.need)+' para '+x.essential.days+' días'):'')
            +(x.essential.budgetShortfall?row('Necesidades fuera del máximo autorizado',M(x.essential.budgetShortfall)):'')
            +row('Presupuesto cotidiano restante',cash(x.review?null:x.budgetIdeal),'Al ideal · máximo restante '+cash(x.review?null:x.budgetMax))
            +(x.rules.length?'<details><summary>Categorías incluidas</summary>'+x.rules.map(b=>row(b.name,
                b.review?'Por revisar':M(b.max),'Ideal '+M(b.idealLimit)+' · máximo '+M(b.maxLimit)+' · consumido '+M(b.spent))).join('')+'</details>':''),true)
        +disclosure('Replanificación',
            row('Exceso del presupuesto mensual original',M(Math.max(0,-x.original.max)),'Sobre el ideal original '+M(Math.max(0,-x.original.ideal)))
            +(x.replan?row('Exceso del plan hasta el próximo cobro',M(Math.max(0,-x.replan.max)),
                'Exceso original al confirmar '+M(x.replan.plan.original?.maxExcess??0))
                +row('Consumido del plan hasta el próximo cobro',M(x.replan.consumed),'Vigente hasta '+D(x.through))
                :'<p>Sin replanificación activa.</p>')
            +(history?'<h3>Historial de replanificaciones</h3>'+history:''),!!x.replan)
        +disclosure('Liquidez',
            row('Liquidez no comprometida',M(x.nonCommitted),'Hasta '+D(x.liquidityHorizon)+' · excluye cobros futuros')
            +row('Liquidez para gasto cotidiano',M(x.liquidity))+row('Próximo ingreso previsto',x.next||'Sin fecha')
            +row('Días para distribuir',String(x.remainingDays),'Hasta '+D(x.through)))
        +disclosure('Fondos protegidos',
            row('Obligaciones y objetivos próximos',M(x.commitments))+row('Compras respaldadas con efectivo',M(x.cardReserve))
            +row('Ahorro y otras partidas protegidas',M(x.otherBudgets))+row('Reservas asignadas',M(x.virtual))+row('Colchón de seguridad',M(x.buffer)))
        +disclosure('Obligaciones antes del próximo cobro',
            (x.upcomingObligations.map(o=>row(o.name,M(o.remaining),
                [o.dueDate&&'Vence '+D(o.dueDate),o.expectedDebitDate&&'Débito '+D(o.expectedDebitDate)].filter(Boolean).join(' · '))).join('')
                +x.openingCommitments.map(o=>row(s.cards.find(c=>c.id===o.id)?.name||'Tarjeta',M(o.amount),'Saldo anterior')).join('')
                ||'<p>Sin obligaciones pendientes antes del cobro.</p>'))
        +disclosure('Obligaciones financiadas con el próximo cobro',
            nextDebts.map(debtRow).join('')||'<p>Sin obligaciones asignadas a este cobro.</p>')
        +disclosure('Excesos por categoría',
            (x.excesses.map(b=>row(b.name,M(b.max),'Sobre el ideal '+M(b.ideal))).join('')||'<p>Sin excesos por categoría.</p>')
            +(x.excluded.length?'<h3>Categorías fuera del gasto cotidiano</h3>'+x.excluded.map(b=>row(b.name,budgetTypes[b.type],'Consumido '+M(b.spent))).join(''):''));
}

function dashboard(v) {
    const balance = `<section class="card hero">
        <div class="hero-top"><span>${icon('wallet')} Saldo consolidado real</span><small>${D(d)}</small></div>
        <div class="big num" id="balance">${M(v.balance)}</div>
        <div class="hero-safe"><span>Liquidez no comprometida</span><strong class="num" id="safe">${M(v.safe)}</strong></div>
        <small>Hasta el ${D(v.horizon)} · cobros futuros excluidos</small>
    </section>`;
    const end=E.addDays(d,30);
    const forecast=E.forecast(s,d,30);
    const projected=forecast.at(-1).cash;
    const later=v.horizon<end?E.obligations(s,end).filter(o=>o.essential&&o.dueDate>v.horizon&&o.dueDate<=end).reduce((n,o)=>n+o.remaining,0):0;
    const deficit = v.raw<0 ? `<div class="notice" role="status"><strong>Déficit estimado ${M(-v.raw)}</strong>
        <p>Incluye compromisos esenciales, presupuestos, reservas y colchón de seguridad.</p>${btn('Ver calendario','calendar')}</div>` : '';
    const actions = `<div class="quick actions">${btn('Ingreso','income','','primary')}${btn('Gasto','expense','','primary')}${btn('Transferir','transfer')}</div>`;
    const favorites=F.homeAccounts(s.accounts);
    const homeAccounts=card('Mis cuentas',(favorites.length?workspace.accountTiles(favorites,false,true):'<p class="muted">Sin cuentas visibles en Inicio.</p>')
        +btn('Ver todas','accounts'));
    const commitments = card('Próximos compromisos',v.essentials.slice(0,3).map(o=>row(o.name,M(o.remaining),o.dueDate)).join('')
        ||'<p class="muted">Sin vencimientos esenciales en este horizonte.</p>');
    const upcoming = E.incomes(s,d,E.addDays(d,62)).slice(0,3);
    const income = card('Próximos ingresos',upcoming.length?upcoming.map(i=>row(i.name,M(i.remaining),D(i.date)+' · '+incomeDestination(i))
        +btn('Confirmar acreditación','receive',i.id)).join(''):'<p class="muted">Sin cobros previstos.</p>');
    const budgets = section('Presupuestos restantes',v.budgets.map(b=>row(b.name,M(E.budgetLeft(s,b)))).join('')+btn('Ver presupuestos','tab','Presupuestos'));
    const cashCardReserve=v.cardReserve+v.essentials.filter(o=>o.kind==='card_cycle').reduce((n,o)=>n+o.remaining,0);
    const cards = section('Reservas de tarjetas',row('Respaldo requerido en efectivo',M(cashCardReserve))
        +row('Financiación con cobros previstos',M(v.plannedDebts.filter(p=>p.cardId).reduce((n,p)=>n+p.allocated,0)))
        +btn('Ver tarjetas y promociones','cards')+E.cardAlerts(s,d).map(x=>`<p class="muted">${esc(D(s.settings.hideAmounts?x.replace(/[\d.,]+\s*₲/g,'•••• ₲'):x))}</p>`).join(''));
    const goals = section('Objetivos',s.goals.slice(0,3).map(g=>row(g.name,F.goalProgress(s,g).percent+' %')).join('')+btn('Ver objetivos','goals'));
    const tools = `<div class="actions">${btn('Planificación','tab','Planificación')}${btn('Informes','tab','Informes')}${btn('¿Qué debo pagar hoy?','recommend','','primary')}${btn('¿Puedo gastar este importe?','simulate')}</div>`;
    const recent=[...s.transactions].filter(t=>!t.historical&&!t.voided).sort((a,b)=>b.date.localeCompare(a.date)).slice(0,3);
    const recentView=recent.length?section('Movimientos recientes',recent.map(t=>workspace.transactionRow(t)).join('')+btn('Ver historial','tx-history')):'';
    return spendingCard()+balance+homeAccounts+migrationBudgetReviews()+deficit+actions+recentView+commitments+income+budgets+cards+tools+goals
        +section('Cómo se calcula la liquidez no comprometida',row('Compromisos esenciales',M(v.commitments))
        +row('Presupuestos protegidos',M(v.budgetReserve))+row('Reservas adicionales',M(v.virtual))+row('Respaldo de compras por fuera de compromisos',M(v.cardReserve))
        +row('Compromisos posteriores dentro de 30 días',M(later))+row('Saldo proyectado a 30 días',M(projected),'Incluye cobros previstos y asignaciones del plan')
        +row('Colchón de seguridad',M(s.settings.safetyBuffer||0))+btn('Sueldo con descuentos','salary')+btn('Calendario y proyección','calendar'));
}

const toolTile = ([name,caption,action,glyph,id='']) =>
    `<button data-act="${action}" data-id="${esc(id)}" class="tool-tile"><span class="tile-icon">${icon(glyph)}</span><strong>${esc(name)}</strong><small>${esc(caption)}</small></button>`;
function moreView() {
    return card('Herramientas financieras','<div class="tool-grid">'+[
        ['Cuentas','Saldos y conciliación','accounts','bank'],['Tarjetas','Crédito y extractos','cards','card'],
        ['Promociones','Beneficios y topes','promos','tags'],['Presupuestos','Límites y reservas','tab','wallet','Presupuestos'],
        ['Planificación','Escenarios y ahorro','tab','calendar','Planificación'],['Informes','PDF locales','tab','book','Informes'],
        ['Deudas','Préstamos y cuotas','debts','activity'],['Calendario','Planificación de pagos','calendar','calendar'],
        ['Objetivos','Ahorro y progreso','goals','goal'],['Ingresos previstos','Próximos cobros','expected','plus'],
        ['Suscripciones','Cargos y renovaciones','subscriptions','transfer'],['Datos pendientes','Tareas de revisión','pending','check']
    ].map(toolTile).join('')+'</div>')+card('Preferencias y datos','<div class="tool-grid">'+[
        ['Configuración','Apariencia y categorías','settings','settings'],['Respaldos','Importar y exportar','tab','shield','Respaldos']
    ].map(toolTile).join('')+'</div>');
}
function backupsView() {
    return card('Respaldo privado','<div class="actions">'+btn('Importar JSON','import')+btn('Exportar JSON','export')
        +btn('Exportar CSV','csv')+btn('Restaurar respaldo anterior','restore')+'</div>'
        +'<p>Guardar el respaldo fuera del navegador permite recuperar la contabilidad si se pierde el dispositivo o se borran los datos del sitio.</p>'
        +btn('Respaldos de promociones','promos'));
}
async function commit(next, options) {
    revision = await save(E.validate(E.syncDailyPlanConsumption(next)), 'current', revision, options);
    s = next;
    if(!options?.guard || !('value' in options.guard)) render();
}
const systemTheme = matchMedia('(prefers-color-scheme: dark)');
function render() {
    d=date();
    const settings=s.settings;
    document.body.classList.toggle('dark',settings.theme==='system'?systemTheme.matches:(settings.theme??(settings.darkMode?'dark':'light'))==='dark');
    document.body.dataset.text=['compact','large'].includes(settings.textSize)?settings.textSize:'normal';
    document.body.classList.toggle('no-motion',!!settings.reduceMotion);
    document.body.classList.toggle('compact-obligations',settings.obligationLayout==='compact');
    $('privacy').setAttribute('aria-pressed',String(!!settings.hideAmounts));
    const nav=$('nav');
    if(!nav.childElementCount) nav.innerHTML=tabs.map(([name,label,glyph]) => {
        const short = {Movimientos:'Movim.',Obligaciones:'Obligac.'}[name];
        return `<button data-act="tab" data-id="${name}" aria-label="${label}">
            ${icon(glyph)}<span class="${short?'nav-full':''}">${label}</span>${short?`<span class="nav-short">${short}</span>`:''}</button>`;
    }).join('');
    const activeNav=tabs.some(([name])=>name===tab)?tab:'Más';
    for(const item of nav.children) {
        if(item.dataset.id===activeNav)item.setAttribute('aria-current','page');
        else item.removeAttribute('aria-current');
    }
    const v=E.overview(s,d);
    let h='';
    if(!s.accounts.length && tab==='Inicio'){
        $('app').innerHTML=card('Bienvenido','<p>Tu información se guarda en este dispositivo. Importá tu respaldo privado o creá una cuenta.</p>'
            +'<div class="actions">'+btn('Importar respaldo','import','','primary')+btn('Cargar demostración','demo')
            +btn('Crear cuenta','account-edit')+btn('Promociones y beneficios','promos')+'</div>');
        return;
    }
if(tab==='Tarjetas'){h=cardsView(v)}
if(tab==='Promociones'){h=promo.view()}
if(tab==='Inicio') h=dashboard(v);
if(tab==='Movimientos'){
    const rows=[...s.transactions].reverse().filter(t=>(movementState==='all'||!!t.voided===(movementState==='void'))
        &&(movementType==='all'||(['purchase','payment'].includes(t.cardAction)?t.cardAction:t.type)===movementType));
    h=card('Movimientos','<div class="actions">'+btn('Gasto','expense','','primary')+btn('Ingreso','income')+btn('Transferir','transfer')
        +'</div><div class="actions" aria-label="Estado de los movimientos">'
        +[['active','Activos'],['void','Anulados'],['all','Todos']].map(([id,label])=>btn(label,'history-state',id,id===movementState?'primary':'')).join('')
        +'</div><div class="actions" aria-label="Tipo de movimiento">'
        +movementTypes.map(([id,label])=>btn(label,'history-type',id,id===movementType?'primary':'')).join('')+'</div>'
        +movementDuplicateReviews()
        +(rows.map(t=>`<article class="entry">${workspace.transactionRow(t)}
            <div class="actions">${F.editable(t)?btn(t.salaryBatchId?'Anular lote salarial':'Anular','undo',t.id):''}</div></article>`).join('')
            ||'<p>Sin movimientos para estos filtros.</p>'));
}
if(tab==='Obligaciones') h=workspace.obligationsView();
if(tab==='Cuentas') h=workspace.accountsView();
if(tab==='Datos pendientes') h=workspace.pendingView();
if(tab==='Respaldos') h=backupsView();
if(tab==='Presupuestos'){
const spending=spendingPosition(s,d);
const jointIds=new Set(spending.joint||spending.replan?spending.rules.map(b=>b.id):[]);
const planned=v.budgets.filter(b=>!jointIds.has(b.id)).reduce((n,b)=>n+Math.max(0,b.maxAmount-E.spent(s,b)),0)
    +(spending.joint||spending.replan?Math.max(0,spending.review?spending.joint.max:spending.budgetMax):0);
const jointly=Math.max(0,v.raw+v.budgetReserve);
h=migrationBudgetReviews()+card('Presupuestos',btn(showArchivedBudgets?'Ver activos':'Ver archivados','budget-filter')+btn('Editar límite cotidiano conjunto','daily-plan')+row('Máximo restante de todos los presupuestos',M(planned))+row('Disponibilidad conjunta hasta próximo cobro',M(jointly))
+row('Máximo sin financiar',M(Math.max(0,planned-jointly)))+(showArchivedBudgets?archivedBudgetRows():v.budgets.map(b=>`<div class="row budget-${E.spent(s,b)>b.maxAmount?'over':E.spent(s,b)>b.idealAmount?'warn':'ok'}"><div>${esc(b.name)}<br><small>${esc(budgetTypes[budgetType(b)])} · Ideal ${M(b.idealAmount)} · Máximo ${M(b.maxAmount)} · Consumido ${M(E.spent(s,b))} · ${E.spent(s,b)>b.maxAmount?'Por encima del máximo':E.spent(s,b)>b.idealAmount?'Entre ideal y máximo':'Dentro del ideal'} · Restante al máximo ${M(Math.max(0,b.maxAmount-E.spent(s,b)))} · Exceso ${M(Math.max(0,E.spent(s,b)-b.maxAmount))} · Por día hasta próximo cobro ${M(Math.floor(E.budgetLeft(s,b)/(Math.round((Date.parse(v.horizon)-Date.parse(d))/86400000)+1)))}</small><progress max="${b.amount||1}" value="${E.spent(s,b)}"></progress>${btn('Editar','budget',b.id)}${btn('Ver gastos','budget-expenses',b.id)}</div><div class="num">${M(E.budgetLeft(s,b))}</div></div>`).join(''))+btn('+ Presupuesto','newbudget'));h+=card('Reservas virtuales',s.reserves.filter(r=>!r.released).map(r=>row(r.name||r.targetId,M(E.effectiveReserve(s,r)))+btn('Liberar','release',r.id)).join('')||'<p>Sin reservas explícitas.</p>')}
if(tab==='Más') h=moreView();
if(tab==='Recomendaciones'){h=card('¿Qué debo pagar hoy?',`<p>Saldo ${M(v.balance)}. Protegé ${M(v.budgetReserve)} de presupuestos. Propuesta escalonada; los saldos son acumulativos. Recalculá después de cada pago.</p>`+E.recommend(s,d).map(o=>`<div class="row"><div><strong>${esc(o.name)}</strong><br><small>${esc(D(o.dueDate)||'Fecha a acordar')} · ${esc(o.action)}</small><p>${esc(o.reason)}</p><small>Saldo si se paga la sugerencia: ${M(o.after)}</small><div class="actions">${o.recommended>0&&!o.automatic?btn('Registrar sugerencia','payrec',o.id):''}${btn(o.automatic?'Confirmar débito real':'Registrar otro importe','pay',o.id)}${o.kind==='card_cycle'?'':btn('Reservar','reserve',o.id)+btn('Posponer','editob',o.id)}</div></div><div class="num">${M(o.recommended)}</div></div>`).join(''))}
if(tab==='Deudas'){h=card('Préstamos',s.loans.map(l=>`<div class="row"><div><strong>${esc(l.name)}</strong><br><small>${esc(l.status==='refinanced'?'Cancelado por refinanciación':l.scheduleStatus?status(l.scheduleStatus):'Vigente')} · TAN ${esc(l.rateTan??'Sin dato')}%</small><br><small>${(l.paymentSchedule||[]).length} cuotas programadas de apertura</small><br>${btn('Actualizar','loan-edit',l.id)}${l.status==='refinanced'?'':btn('Añadir cuota','loan-schedule',l.id)}</div><div class="num">${l.outstandingPrincipal==null?'Capital a actualizar':M(l.outstandingPrincipal)}</div></div>`).join(''))+card('Tarjetas',s.cards.map(c=>{let o=s.obligations.find(o=>o.id===c.id);let rem=o?E.left(s,o):c.currentDebt;return row(c.name,rem==null?'Residuo a verificar':M(rem),o&&rem===0?'Liquidación registrada · verificar residuos':status(c.status))}).join(''))}
if(tab==='Calendario'){
    const endMonth=projectionDays>90?E.addDays(E.monthDate(d.slice(0,7),31),1).slice(0,7):null;
    let last=endMonth;
    for(let i=1;i<(projectionDays===180?6:12)&&last;i++)last=E.nextMonth(last);
    const days=last?Math.round((Date.parse(E.addDays(last+'-01',-1))-Date.parse(d))/86400000):projectionDays-1;
    const expected=E.forecast(s,d,days,{scenario:projectionScenario});
    const delayed=E.projectionSummary(E.forecast(s,d,days,{includeExpected:false,scenario:projectionScenario}));
    const result=E.projectionSummary(expected), through=expected.at(-1).date;
    const reviews=E.projectionReviews(s,d,through,{scenario:projectionScenario});
    const accountName=id=>s.accounts.some(a=>a.id===id)?F.accountLabel(s.accounts.find(a=>a.id===id)):'Sin cuenta asignada';
    const months=result.months.map(month=>{
        const eventsByAccount=new Map();
        for(const event of month.events){
            const key=event.accountId||'';
            const events=eventsByAccount.get(key)||[];
            events.push(event);
            eventsByAccount.set(key,events);
        }
        const detail=[...eventsByAccount].map(([id,events])=>`<details><summary>${esc(accountName(id))}</summary>`
            +events.map(e=>row(e.name||(e.direction==='in'?'Cobro previsto':'Compromiso previsto'),
                (e.direction==='in'?'+':'−')+M(e.bankAmount||e.amount),
                D(e.date)+' · '+(e.kind==='budget'?'Presupuesto':e.kind==='reserve'?'Reserva o cobertura':e.direction==='in'?'Ingreso bancario':'Egreso bancario'))).join('')
            +'</details>').join('');
        return `<details><summary>${esc(month.month)}${month.partial?' · parcial':''} · ${M(month.closing)}</summary>`
            +row('Saldo bancario inicial',M(month.opening),month.start+' a '+month.end)
            +row('Ingresos previstos',M(month.income))+row('Egresos bancarios previstos',M(month.outgoing))
            +row('Saldo bancario al cierre',M(month.closing))+row('Asignaciones netas al cierre',M(month.assigned))
            +row('Disponible libre al cierre',M(month.free))+row('Menor disponible',M(month.minimum.cash),month.minimum.date)
            +'<details><summary>Saldos por cuenta al cierre</summary>'
            +Object.entries(month.accounts).map(([id,amount])=>row(accountName(id),M(amount))).join('')+'</details>'+detail+'</details>';
    }).join('');
    h=workspace.calendarView(section('Proyección de liquidez',
        '<div class="actions">'+[[30,'30 días'],[60,'60 días'],[90,'90 días'],[180,'6 meses'],[365,'12 meses']]
            .map(([n,label])=>btn(label,'projection',n,n===projectionDays?'primary':'')).join('')+'</div>'
        +'<div class="actions">'+[['conservative','Conservador'],['base','Habitual'],['optimistic','Optimista'],['custom','Personalizado']]
            .map(([id,label])=>btn(label,'projection-scenario',id,id===projectionScenario?'primary':'')).join('')+'</div>'
        +'<p>Saldo inicial + ingresos − egresos = saldo bancario final. El disponible libre incorpora presupuestos, reservas y fondos comprometidos. Los horizontes de 6 y 12 meses cierran al final de un mes calendario.</p>'
        +'<p>'+esc({conservative:'Guardias al escenario conservador y aumentos confirmados.',base:'Guardias al escenario habitual y aumentos confirmados.',optimistic:'Usa la estimación optimista de guardias, o la habitual si no se configuró. Admite aumentos todavía esperados.',custom:'Usa la estimación personalizada de guardias y la política de aumentos configurada.'}[projectionScenario])+'</p>'
        +(reviews.length?'<h3>Proyección pendiente de conciliación</h3>'+reviews.map(x=>row(x.name,x.reason)).join(''):'')
        +row('Menor disponible previsto',M(result.minimum.cash),result.minimum.date)
        +row('Primer día con déficit',result.firstDeficit?.date||'Sin déficit','Déficit máximo '+M(result.maxDeficit))
        +row('Meses con déficit',result.deficitMonths.join(' · ')||'Ninguno')
        +row('Mínimo si se retrasan todos los cobros',M(delayed.minimum.cash))
        +'<details open><summary>Saldo previsto al cierre de cada mes o periodo</summary>'+months+'</details>'));
}
if(tab==='Objetivos') h=workspace.goalsView();
if(tab==='Ingresos previstos')h=expectedIncomeView();
if(tab==='Suscripciones') h=workspace.subscriptionsView();
if(tab==='Planificación')h=planner.view();
if(tab==='Informes')h=reports.view();
if(tab==='Configuración') h=card('Configuración','<div class="actions">'+btn('Apariencia','appearance','','primary')
    +btn('Agregar cuenta','account-edit')+btn('Colchón de seguridad','buffer')+btn('Agregar categoría','category')
    +btn('Promociones y beneficios','promos')+btn('Respaldos','tab','Respaldos')+'</div>')
    +section('Administrar datos locales',btn('Borrar datos locales','reset'));
$('app').innerHTML=h||card('Sin datos','<p>Sin registros.</p>')}
const pendingIncome = () => E.incomes(s,d,E.addDays(d,90),{includePending:true});
const destinationOptions = () => [['','Sin cuenta asignada'],...F.orderedAccounts(s.accounts)
    .filter(a=>!a.archived).map(a=>[a.id,F.accountLabel(a)])];

function incomeDestination(income) {
    const account=s.accounts.find(a=>a.id===income.accountId);
    return account?`${F.accountLabel(account)}${account.archived?' · archivada':''}`:'Sin cuenta asignada';
}

const awaitingReceipt='Cobro marcado como recibido sin movimiento vinculado';
const incomeStatus={estimated:'Estimado',invoiced:'Facturado',partial:'Parcialmente cobrado',received:'Cobrado',cancelled:'Cancelado',review:'Requiere conciliación'};
let incomeFilter='all';
function incomeRows(duplicates=E.possibleDuplicateMovements(s)){
    const through=duplicates.reduce((last,pair)=>[last,pair.incomeDate,pair.first.date,pair.second.date].filter(Boolean).sort().at(-1),E.addDays(d,90));
    const byIncome=new Map();
    for(const pair of duplicates.filter(p=>p.incomeId)){
        const list=byIncome.get(pair.incomeId)||[];
        list.push(pair);
        byIncome.set(pair.incomeId,list);
    }
    return E.incomes(s,d,through,{includePending:true,includeSettled:true})
        .map(i=>({...i,duplicatePairs:byIncome.get(i.id)||[]}))
        .filter(i=>!i.date||i.date>=d.slice(0,7)+'-01'||i.remaining||i.review||i.duplicatePairs.length);
}

function duplicateReceiptRow(t){
    const account=s.accounts.find(a=>a.id===t.accountId);
    return row(t.description||t.name||'Movimiento',M(t.amount),[D(t.date),account?F.accountLabel(account):'Sin cuenta asignada',
        t.reference,t.id].filter(Boolean).join(' · '));
}

function expectedIncomeView() {
    const rows=incomeRows(), list=rows.filter(i=>incomeFilter==='all'||incomeFilter==='pending'&&i.remaining>0&&i.state!=='review'
        ||i.state===incomeFilter||incomeFilter==='review'&&i.duplicatePairs.length);
    const amounts=E.salaryBreakdown(s,rows);
    const sources=s.incomes.fixed.map(i=>{
        const concepts=(i.payouts||[]).map((p,index)=>E.recurringPayoutConcept(i,p,index)).filter(Boolean);
        return row(i.name||i.id,'',concepts.map(key=>E.recurringIncomeConcepts[key]).join(' · ')||'Fuente heredada sin concepto asignado')
            +btn('Editar fuente','plan-source',i.id);
    }).join('');
    const filters=[['all','Todos'],['pending','Pendientes'],['received','Cobrados'],['cancelled','Cancelados'],['review','Revisar']];
    return card('Ingresos previstos',btn('Nuevo ingreso previsto','newincome','','primary')
        +btn('Configurar guardias','plan-guards')+btn('Nueva fuente','plan-source')
        +'<div class="chips">'+filters.map(([id,label])=>btn(label,'income-filter',id,incomeFilter===id?'selected':'')).join('')+'</div>'
        +(rows.some(i=>i.review)?'<p class="bad">Hay previsiones por conciliar. La proyección mantiene esas partidas pendientes de revisión.</p>':'')
        +(list.length?list.map(i=>row(i.name,M(i.remaining),[D(i.date)||'Sin fecha prevista',
            i.state==='received'&&i.collected>i.amount&&!i.duplicatePairs.length?'Cobrado por encima de lo previsto':incomeStatus[i.state],incomeDestination(i),
            'Estimado '+M(i.estimatedAmount),i.invoicedAmount!=null?'Facturado '+M(i.invoicedAmount):null,'Cobrado '+M(i.collected),i.review].filter(Boolean).join(' · '))
            +(amounts.get(i.id).paid?row('Descuentos confirmados · '+i.name,M(amounts.get(i.id).paid),
                'Acreditado '+M(amounts.get(i.id).credited)):'')
            +i.duplicatePairs.map(p=>'<div class="entry"><strong>Posible cobro duplicado</strong>'
                +duplicateReceiptRow(p.first)+duplicateReceiptRow(p.second)
                +btn('Revisar cobros duplicados','movement-duplicate',p.id)+'</div>').join('')
            +'<div class="actions">'+btn('Editar este mes','plan-income',i.id)
            +(i.review?btn('Conciliar previsión','income-review',i.id):'')
            +(i.remaining&&!i.review?btn('Confirmar cobro','receive',i.id)+btn('Cambiar destino','income-target',i.id):'')
            +(i.conceptId?.startsWith('mspbs-')?btn('Conciliar sueldo con descuentos','salary',i.id):'')
            +((!['cancelled','review'].includes(i.state)||i.review===awaitingReceipt)?btn('Vincular ingreso registrado','income-link',i.id):'')
            +'</div>').join(''):'<p>Sin ingresos para este filtro.</p>')
        +(sources?'<details><summary>Fuentes recurrentes</summary>'+sources+'</details>':''));
}

function movementDuplicateReviews(){
    const pairs=E.possibleDuplicateMovements(s);
    if(!pairs.length)return '';
    return '<details><summary>Posibles movimientos duplicados ('+pairs.length+')</summary>'
        +pairs.map(({id,first,second})=>row(first.description||first.name||'Movimiento',M(first.amount),D(first.date)+' · '+F.accountLabel(s.accounts.find(a=>a.id===first.accountId)||{}))
            +btn('Revisar coincidencia','movement-duplicate',id)).join('')+'</details>';
}

function openMovementDuplicate(id){
    const pair=E.possibleDuplicateMovements(s).find(p=>p.id===id);
    if(!pair)throw Error('La coincidencia ya no está disponible');
    const label=(keep,other)=>'Conservar '+keep.id+' · '+D(keep.date)+' · anular '+other.id
        +(other.salaryBatchId||other.goalPurchaseId||other.settlementBatchId?' y su lote vinculado':'');
    open('Conciliar posibles duplicados',duplicateReceiptRow(pair.first)+duplicateReceiptRow(pair.second)
        +select('decision','Movimiento válido',[['','Elegí una opción'],['distinct','Ambos son válidos'],
            ['first',label(pair.first,pair.second)],['second',label(pair.second,pair.first)]]),async f=>{
            const decision={first:pair.second.id,second:pair.first.id,distinct:'distinct'}[f.decision];
            if(!decision)throw Error('Elegí una resolución');
            const next=E.reconcileDuplicateMovement(s,id,decision);
            if(decision!=='distinct'&&!confirm('¿Confirmás la anulación? Saldo consolidado resultante '+M(E.balance(next))))return false;
            await commit(next);return true;
        });
}

function reconcileIncome(action,id){
    const rows=incomeRows(), i=rows.find(r=>r.id===id);
    if(!i)throw Error('Ingreso previsto no disponible');
    if(action==='income-link'){
        const through=s.transactions.reduce((date,t)=>t.date>date?t.date:date,E.addDays(d,90));
        const attached=new Set(E.incomes(s,d,through,{includePending:true,includeSettled:true})
            .flatMap(row=>[row.id,...(row.aliases||[])]));
        const candidates=s.transactions.filter(t=>t.type==='income'&&!attached.has(t.incomeId)&&!t.voided&&!t.historical&&!t.adjustment
            &&!t.reconciliationOnly&&t.affectsBalance!==false&&t.cardAction!=='refund'&&t.promoAction!=='refund');
        if(!candidates.length)throw Error('No hay ingresos reales sin vincular');
        open('Vincular ingreso registrado',row(i.name,M(i.remaining))+select('movement','Movimiento',candidates.map(t=>
            [t.id,D(t.date)+' · '+(t.description||'Ingreso')+' · '+M(t.amount)])),async f=>{
                const next=structuredClone(s), t=next.transactions.find(t=>t.id===f.movement);
                if(!t||attached.has(t.incomeId)||t.voided)throw Error('El movimiento ya no está disponible');
                if(t.incomeId)t.incomeLinkHistory=[...(t.incomeLinkHistory||[]),t.incomeId];
                t.incomeId=i.canonicalId||i.id;
                await commit(next);return true;
            });
        return;
    }
    const entries=s.incomes.scheduled.filter(x=>x.id===id||i.aliases?.includes(x.id));
    if(!entries.length)throw Error('Revisá el registro manual que comparte esta fuente');
    const period=i.occurrenceMonth||i.date?.slice(0,7);
    const choices=rows.filter(j=>j.canonicalId&&j.occurrenceMonth===period&&j.canonicalId!==i.canonicalId);
    open('Conciliar previsión',row(i.name,i.review)
        +select('scheduled','Registro programado',entries.map(x=>[x.id,(x.name||x.id)+' · '+(x.date||'Sin fecha')+' · '+M(x.amount)]),id)
        +select('resolution','Resolución',[['independent','Es un ingreso independiente'],['cancel','Cancelar previsión'],...choices.map(j=>
            [j.canonicalId,'Vincular a '+j.name+' · '+j.date])]),async f=>{
                const next=structuredClone(s), entry=next.incomes.scheduled.find(x=>x.id===f.scheduled);
                if(!entry)throw Error('Registro no disponible');
                const aliases=next.incomes.occurrenceAliases??={};
                if(f.resolution==='cancel'){entry.status='cancelled';entry.cancelledDuplicate=true;}
                else if(f.resolution==='independent'){
                    delete aliases[entry.id];
                    for(const key of ['sourceId','seriesId','incomeSourceId','canonicalIncomeId','occurrenceId'])delete entry[key];
                    entry.independent=true;
                    entry.independentConfirmed=true;
                }else{aliases[entry.id]=f.resolution;entry.independent=false;entry.independentConfirmed=false;}
                await commit(next);return true;
            });
}

function openExpectedIncome() {
    open('Nuevo ingreso previsto',fld('name','Nombre','text','','required')
        +fld('amount','Importe previsto','number','','required min="1" step="1"')
        +fld('date','Fecha prevista','date',d,'required')
        +select('account','Cuenta de destino',destinationOptions(),''),async f=>{
        const name=f.name.trim();
        if(!name)throw Error('Ingresá un nombre para el cobro');
        const next=structuredClone(s);
        next.incomes.scheduled.push({id:E.uid(),name,amount:Number(f.amount),date:f.date,
            accountId:f.account||null,status:'expected',confidence:'estimated',independent:true});
        await commit(next);
        return true;
    });
}

function openIncomeDestination(id) {
    const i=pendingIncome().find(x=>x.id===id);
    if(!i)throw Error('El ingreso previsto ya no está pendiente');
    open('Cambiar destino',row(i.name,M(i.remaining),i.date||'Sin fecha prevista')
        +select('account','Cuenta de destino',destinationOptions(),i.accountId),async f=>{
        await commit(F.assignIncomeDestination(s,id,f.account,d));
        return true;
    });
}

function open(title,fields,fn,submit='Confirmar'){$('fields').innerHTML=`<h2 id="modal-title">${esc(title)}</h2>${fields}<div id="feedback" class="muted" role="status"></div>`;$('submit').textContent=submit;$('submit').hidden=!fn;modalAction=fn;$('modal').showModal()}
function getOb(id){return E.obligations(s,E.addDays(d,366*6)).find(o=>o.id===id)}
function movement(type,opts={}){const v=E.overview(s,d),budgetOptions=[['','Sin presupuesto asociado'],...v.budgets.map(b=>[b.id,b.name])];const title=type==='income'?'Registrar ingreso':type==='transfer'?'Transferencia':opts.sim?'Simular gasto':opts.ob?'Registrar pago':'Registrar gasto';open(title,fld('amount','Importe (antes del descuento si vinculás una promoción)','number',opts.amount||'','required min="1" step="1"')+select('account','Cuenta',accounts([opts.account]),opts.account)+(type==='expense'&&!opts.ob?select('method','Medio de pago',[['debit','Débito'],['cash','Efectivo'],['transfer','Transferencia bancaria'],...s.cards.map(c=>['card:'+c.id,c.name]),...promo.debitOptions()],opts.debit?'debitcard:'+opts.debit:opts.card?'card:'+opts.card:undefined)+select('promo','Promoción aplicada (opcional)',[['','Sin promoción'],...promo.opts(),...(s.promotions||[]).map(p=>[p.id,p.merchant+' · '+p.percent+'% '+p.type])])+'<details class="payment-details"><summary>Promoción y datos del comercio</summary>'+fld('merchant','Comercio','text')+fld('branch','Sucursal (si corresponde)','text')+fld('wallet','Billetera digital (si corresponde)','text')+promo.paymentFields()+'</details>':'')+(type==='transfer'?select('to','Cuenta destino',accounts().filter(([id])=>id!==opts.account)):'')+fld('date','Fecha','date',d,'required')+fld('time','Hora','time',new Date().toLocaleTimeString('es-PY',{hour:'2-digit',minute:'2-digit',hour12:false}).slice(0,5))+fld('description','Descripción','text',opts.name||'')+(type==='expense'&&!opts.ob?select('category','Categoría',s.categories.map(x=>[x,x]))+select('budget','Presupuesto asociado',budgetOptions):''),async f=>{let t={type,amount:Number(f.amount),accountId:f.account,toAccountId:f.to||undefined,date:f.date,time:f.time,description:f.description||title,category:f.category,budgetId:f.budget||undefined,obligationId:opts.ob,incomeId:opts.inc};if(f.date>d)throw Error('No registrar movimientos futuros como reales');
if(opts.inc&&t.amount>(pendingIncome().find(i=>i.id===opts.inc)?.remaining||0))
    throw Error('El importe supera el saldo previsto. Actualizá la ocurrencia con el importe confirmado.');
t.paymentMethod=f.method||undefined;let warnings=[];let instrument=promo.instFor(f.method);if(f.method?.startsWith('card:')){t.cardId=f.method.slice(5);t.cardAction='purchase';}if(f.method?.startsWith('debitcard:')){if(!promo.canUseDebit(instrument))throw Error('La tarjeta de débito necesita una cuenta activa. Actualizá el vínculo en Mis tarjetas.');
t.debitCardId=instrument.id;t.accountId=instrument.accountId;}let p=promo.find(f.promo);if(p){let q=P.quote(s,p,instrument,{amount:t.amount,date:t.date,category:t.category,merchant:f.merchant,branch:f.branch,time:f.time,wallet:f.wallet,...promo.paymentContext(f)});if(!q.valid)throw Error('Promoción incompatible con los datos registrados. Registrá el gasto sin promoción si ya se realizó.');if(!confirm('Verificá condiciones y cargo real. Beneficio potencial '+M(q.benefit)+'\n'+q.warnings.join(' · ')+'\n¿Confirmás que el descuento directo coincide con el comprobante?'))return false;Object.assign(t,P.purchaseFields(p,q,t.amount,t.date));t.amount=q.charge;}else if(f.promo){let p=(s.promotions||[]).find(x=>x.id===f.promo);if(!p||p.cardId!==t.cardId)throw Error('Promoción de otra tarjeta');let q=E.promotionQuote(p,t.amount,t.date,t.category,s);if(!q.valid)throw Error('Promoción fuera de condiciones registradas');if(!confirm('¿Confirmaste las condiciones y el cargo real?'))return false;Object.assign(t,{originalAmount:t.amount,amount:q.charge,promotionId:p.id,discountAmount:p.type==='discount'?q.benefit:0,expectedRefund:p.type==='rebate'?q.benefit:0});}if(t.cardId)warnings=E.purchaseWarnings(s,t);let after=E.simulate(s,t,d),before=E.overview(s,d);let min=Math.min(...E.forecast(E.addMovement(structuredClone(s),t),d,30).map(x=>x.cash));if(opts.sim){$('feedback').textContent=`Saldo posterior ${M(after.balance)} · liquidez no comprometida ${M(after.safe)} · mínimo proyectado ${M(min)}${after.raw<0?' · ALERTA: déficit '+M(-after.raw):''}`;return false}if(warnings.length&&!confirm(warnings.join('\n')+'\n¿Registrar consumo ya realizado?'))return false;if(type!=='income'&&(after.raw<0&&after.raw<before.raw||min<0)&&!confirm(`Advertencia: saldo libre proyectado ${M(after.raw)}; mínimo estimado ${M(min)}. ¿Registrar igualmente?`))return false;let c=structuredClone(s);E.addMovement(c,t);await commit(c,t.debitCardId?{guard:promo.revisionGuard()}:undefined);if(type==='income'&&!opts.account){tab='Recomendaciones';render()}return true},opts.sim?'Simular':'Registrar');if(type==='expense'&&!opts.ob){const cat=$('f-category'),bud=$('f-budget');const sync=()=>{let label=cat.value,match=/combustible/i.test(label)?/combustible/i:/limpieza/i.test(label)?/limpieza/i:/suscrip/i.test(label)?/suscrip/i:/aliment|supermerc|restaur|salidas/i.test(label)?/cotidianos|alimentación/i:null;if(match){let o=v.budgets.find(b=>match.test(b.name));if(o)bud.value=o.id}};cat.onchange=sync;sync();
const method=$('f-method'), account=$('f-account');
const selectDebitAccount=()=>{
    const instrument=promo.instFor(method.value);
    account.disabled=instrument?.method==='debit';
    if(account.disabled)account.value=instrument.accountId;
};
method.addEventListener('change',selectDebitAccount);
selectDebitAccount();
}}
function cardsView(v) {
    const debit=promo.instruments().filter(c=>c.method==='debit');
    const opened=debit.find(c=>c.id===selectedDebit);
    if(opened)return debitView(opened);
    const metrics=E.cardMetrics(s);
    const live=s.transactions.filter(t=>!t.historical&&!t.voided);
    const buys=live.filter(t=>t.cardAction==='purchase'&&!t.cardFee);
    const refunds=live.filter(t=>t.cardAction==='refund');
    const sum=(items,key='amount')=>items.reduce((n,t)=>n+(t[key]||0),0);
    const fees=sum(live.filter(t=>t.cardFee));
    const chosen=metrics.cards.find(c=>c.id===selectedCard);
    const totalDebt=metrics.oldDebt+metrics.newDebt;
    const reported=metrics.cards.filter(c=>c.reportedAvailable!=null);
    if (chosen) {
        const c=chosen, actions=E.obligations(s,E.addDays(d,366)).filter(o=>o.cardId===c.id||o.id===c.id);
        const st=[...(c.statements||[])].sort((a,b)=>b.cycle.localeCompare(a.cycle))[0];
        const min=E.minimumStatus(s,c,st);
        const m=E.statementRemaining(s,c,st);
        const payments=live.filter(t=>t.cardId===c.id&&t.cardAction==='payment');
        const transactions=s.transactions.filter(t=>t.cardId===c.id||t.obligationId===c.id).reverse();
        let currentCycle,nextCycle;
        if(c.closingDay&&c.dueDay){
            currentCycle=E.cycle(c,d);
            nextCycle=E.cycle(c,E.addDays(currentCycle.closing,1));
        }
        const promotions=promo.list().filter(p=>P.eligible(p,c)&&P.validDate(p,d));
        const installments=transactions.filter(t=>t.installments?.length || t.installmentCount>1
            || t.installments?.count>1 || Number(t.installments)>1);
        return card(c.name,btn('Mis tarjetas','cards')+cardTile(c,false)
            +`<div class="actions">${btn('Compra','card-buy',c.id,'primary')}${btn('Conciliar deuda','plan-card',c.id)}${btn('Liquidar','plan-settle',c.id)}${btn('Extracto','cardstatement',c.id)}
               ${btn('Actualizar','cardedit',c.id)}${btn('Cambiar tipo','credit-convert',c.id)}${btn('Reintegro','cardrefund',c.id)}${btn('Cargos','cardfee',c.id)}${btn('Conciliar saldo','cardstatement',c.id)}</div>`)
            +card('Saldo y crédito',row('Línea de crédito',M(c.creditLimit||0))+row('Deuda actual registrada',M(c.debt))
                +row('Deuda confirmada',c.confirmedDebt==null?'Sin confirmar':M(c.confirmedDebt),c.debtObservedDate)+row('Plan de liquidación',c.plannedSettlementDate||'Sin fecha',c.paymentRestriction?.active?'Restringido por banco':'')+row('Deuda de apertura',c.currentDebt==null?'Por conciliar':M(c.currentDebt),status(c.status))
                +row('Saldo anterior pendiente',M(c.oldDebt))+row('Consumos nuevos pendientes',M(c.newDebt))
                +row('Pagos registrados',M(sum(payments)))+row('Saldo a favor',M(c.credit))
                +v.plannedDebts.filter(p=>p.cardId===c.id).map(p=>row('Financiación prevista · '+p.source,M(p.allocated),[p.due&&'Vence '+D(p.due),p.risk].filter(Boolean).join(' · '))).join('')
                +row('Crédito calculado',M(c.available))+row('Crédito informado',c.reportedAvailable==null?'Sin informar':M(c.reportedAvailable),c.lastUpdated)
                +row('Diferencia por conciliar',c.reportedAvailable==null?'Sin referencia':M(c.reportedAvailable-c.available),
                    'Compará la fecha del dato del banco con los movimientos posteriores antes de registrar un ajuste')
                +row('Uso de línea',c.creditLimit?Math.round(c.debt/c.creditLimit*100)+' %':'Sin referencia')
                +row('Estado comercial',status(c.commercialStatus))+row('Condiciones para evitar intereses',c.graceConditionsVerified?'Confirmadas':'Por verificar'))
            +card('Cierre y vencimientos',row('Cierre actual',currentCycle?D(currentCycle.closing):'Por confirmar')
                +row('Próximo cierre',nextCycle?D(nextCycle.closing):'Por confirmar')
                +row('Vencimiento actual',D(st?.dueDate||c.nextDueDate||currentCycle?.due)||'Por confirmar',
                    st?.dueDate?'Confirmado por extracto':c.nextDueDate?'Informado':'Estimado')
                +row('Próximo vencimiento',D(nextCycle?.due)||'Por confirmar',nextCycle?.estimated?'Estimado':'')
                +row('Fecha recomendada',D(c.recommendedPaymentDate)||'Sin planificar')
                +row('Extracto',st?'Verificado por el usuario':'Pendiente de confirmación')
                +row('Importe confirmado para evitar financiación',m==null?'Sin confirmar':M(m))
                +row('Mínimo vigente',min.amount==null?'Por confirmar':M(min.amount),min.label)
                +(c.minimumPayment!=null&&st?.minimumPayment==null?row('Mínimo histórico',M(c.minimumPayment),'Referencia de apertura'):'')
                +actions.map(o=>row(o.name,M(o.remaining),o.dueDate||'Acordar fecha')+btn('Pagar','pay',o.id)).join(''))
            +section('Movimientos',transactions.map(t=>workspace.transactionRow(t)
                +(!t.historical&&!t.voided&&t.cardAction==='purchase'&&!t.financing?btn('Corregir ciclo','cycle-correct',t.id):'')).join('')||'<p>Sin movimientos.</p>')
            +section('Compras en cuotas',installments.map(t=>workspace.transactionRow(t)).join('')||'<p>Sin cuotas registradas.</p>')
            +section('Reintegros y cargos',transactions.filter(t=>t.cardFee||t.cardAction==='refund').map(t=>workspace.transactionRow(t)).join('')||'<p>Sin registros.</p>')
            +section('Promociones compatibles',promotions.map(p=>row(p.merchant,p.percent==null?'Según modalidad':p.percent+' %',status(p.verification))).join('')+btn('Ver catálogo','promos'));
    }
    const all=[...metrics.cards.map(c=>({...c,method:'credit'})),...debit];
    const visible=all.filter(c=>walletFilter==='all'||c.method===walletFilter);
    const filters=[['all','Todas'],['credit','Crédito'],['debit','Débito']];
    const wallet=card('Mis tarjetas',`<div class="wallet-filters" role="group" aria-label="Filtrar tarjetas">
        ${filters.map(([key,label])=>`<button type="button" data-act="wallet-filter" data-id="${key}" aria-pressed="${key===walletFilter}">${label}<span class="wallet-count" aria-hidden="true">${all.filter(c=>key==='all'||c.method===key).length}</span></button>`).join('')}</div>
        <div class="wallet-grid">${visible.map(c=>cardTile(c)).join('')}</div>
        ${visible.length?'':'<p class="muted">Sin tarjetas en este filtro.</p>'}
        ${walletFilter!=='credit'&&!debit.length?'<p class="wallet-empty-debit">Vinculá una tarjeta de débito a su cuenta o recuperá tus tarjetas desde el respaldo privado de promociones.</p>':''}
        <div class="actions">${btn('Nueva de crédito','newcard','','primary')}${btn('Nueva de débito','debit-edit')}
        ${btn('Comparar compra','simulate')}${btn('Promociones','promos')}</div>`);
    if(walletFilter==='debit')return wallet;
    return wallet
        +card('Resumen de crédito',`<div class="summary-grid">${summaryTile('Deuda total registrada',totalDebt,metrics.unknown?'Hay saldos anteriores por verificar':'')}
           ${summaryTile('Deuda anterior',metrics.oldDebt)}${summaryTile('Consumos nuevos pendientes',metrics.newDebt)}${summaryTile('Crédito calculado',metrics.available)}</div>`
           +row('Crédito informado',reported.length?M(sum(reported,'reportedAvailable')):'No informado',reported.length<metrics.cards.length?'Hay tarjetas sin confirmar':'')
           +row('Reserva necesaria',M(v.cardDebt))+row('Reserva respaldada',M(v.cardDebt-v.cardUnbacked)))
        +section('Actividad y beneficios',row('Compras del mes',M(sum(buys.filter(t=>t.date.startsWith(d.slice(0,7))))))
            +row('Reintegros esperados',M(buys.reduce((n,t)=>n+Math.max(0,(t.expectedRefund||0)-sum(refunds.filter(r=>r.purchaseId===t.id))),0)))
            +row('Reintegros recibidos',M(sum(refunds)))+row('Costo neto de compras registradas',M(sum(buys)-sum(refunds)))
            +row('Descuentos directos',M(sum(buys,'discountAmount')))+row('Intereses y comisiones',M(fees))
            +row('Beneficio neto registrado',M(sum(refunds)+sum(buys,'discountAmount')-fees)))
        +section('Alertas',E.cardAlerts(s,d).map(message=>`<p>${esc(D(s.settings.hideAmounts?message.replace(/[\d.,]+\s*₲/g,'•••• ₲'):message))}</p>`).join('')+btn('Configurar alertas','cardalerts'))
        +section('Promociones manuales',btn('Nueva promoción','promotion')+(s.promotions||[]).map(p=>
            row(p.merchant,`${p.percent} % · ${p.type==='discount'?'Descuento':'Reintegro'}`,status(p.status))+btn('Editar','promotion',p.id)).join(''));
}
function cardTile(c,clickable=true) {
    const method=c.method||'credit';
    const product=c.productCategory||c.level||c.product||'';
    const account=method==='debit'?s.accounts.find(a=>a.id===c.accountId):null;
    const figures=method==='debit'
        ? [['Saldo en cuenta',account?M(E.accountBalance(s,account.id)):'Sin vincular']]
        : [['Línea',c.creditLimit==null?'Sin informar':M(c.creditLimit)],['Deuda registrada',M(c.debt)]];
    return walletFace(c,{figures,
        esc,method,detail:product,action:clickable?(method==='debit'?'debit-detail':'card-detail'):null,
        accessibleName:`${c.name||c.bank} · ${method==='debit'?'Débito':'Crédito'}`
    });
}

function cardAppearance(c={},method='credit') {
    const templates=cardTemplatesFor(method);
    return select('template','Plantilla gráfica',templates,templates.some(([key])=>key===c.template)?c.template:'auto')
        +select('color','Color',[['','Color de plantilla'],...Object.entries(colors)],c.color||'')
        +fld('lastFour','Últimos cuatro dígitos (opcional)','text',lastDigits(c),'maxlength="4" pattern="[0-9]{4}" inputmode="numeric"')
        +`<details class="payment-details"><summary>Ilustración personal</summary>
            <p>Elegí un fondo decorativo propio. La imagen se guarda en este dispositivo y en el respaldo privado.</p>
            <label for="f-artwork">Imagen JPG, PNG o WebP</label><input id="f-artwork" type="file" name="artwork" accept="image/jpeg,image/png,image/webp">
            ${c.artwork?'<label><input type="checkbox" name="removeArtwork"> Quitar la ilustración actual</label>':''}</details>`
        +(method==='credit'?fld('recommended','Fecha sugerida de liquidación','date',c.recommendedPaymentDate||''):'');
}

async function cardStyle(f,previous,method='credit') {
    if(f.lastFour&&!/^\d{4}$/.test(f.lastFour))throw Error('Guardá únicamente cuatro dígitos');
    if(!cardTemplatesFor(method).some(([key])=>key===f.template))throw Error('Plantilla inválida');
    const fields={color:f.color||null,template:f.template,last4:f.lastFour||null,lastFour:undefined,
        artwork:await readCardArt(f.artwork,previous?.artwork,f.removeArtwork)};
    if(method==='credit')fields.recommendedPaymentDate=f.recommended||null;
    return fields;
}

function debitView(c) {
    const a=s.accounts.find(a=>a.id===c.accountId), {purchases,refunds}=debitActivity(s.transactions,c.id);
    const matching=promo.list().filter(p=>P.eligible(p,c)&&P.validDate(p,d));
    const history=items=>[...items].reverse().map(t=>workspace.transactionRow(t,a?.id)).join('')||'<p>Sin registros.</p>';
    return card(c.name,btn('Mis tarjetas','cards')+cardTile(c,false)
        +`<div class="actions">${promo.canUseDebit(c)?btn('Compra','debit-buy',c.id,'primary'):''}
        ${btn('Actualizar','debit-edit',c.id)}${btn('Cambiar tipo','debit-convert',c.id)}${purchases.some(t=>!t.historical&&!t.voided)?btn('Reintegro','debit-refund',c.id):''}</div>`)
        +card('Cuenta asociada',a?row(F.accountLabel(a),M(E.accountBalance(s,a.id)),a.archived?'Cuenta archivada':'Saldo de la cuenta')
            +btn('Ver cuenta','account-detail',a.id):'<p>Vinculá una cuenta bancaria para registrar compras.</p>')
        +section('Movimientos con esta tarjeta',history(purchases))
        +section('Reintegros',history(refunds))
        +section('Promociones compatibles',matching.map(p=>row(p.merchant,p.percent==null?'Según modalidad':p.percent+' %',status(p.verification))).join('')
            +btn('Ver catálogo','promos'));
}

function openDebitEditor(id,fromPromos=false) {
    const c=promo.instruments().find(c=>c.method==='debit'&&c.id===id);
    const bankAccounts=s.accounts.filter(a=>a.type!=='cash'&&(!a.archived||a.id===c?.accountId));
    if(!bankAccounts.length)throw Error('Creá una cuenta bancaria o de ahorro antes de registrar una tarjeta de débito');
    open(c?'Actualizar débito':'Nueva tarjeta de débito',
        fld('name','Alias','text',c?.name||'','required maxlength="64"')+
        fld('bank','Banco (igual al catálogo)','text',c?.bank||'','required maxlength="64"')+
        fld('brand','Marca','text',c?.brand||'','maxlength="40"')+
        fld('level','Tipo o producto','text',c?.level||'','maxlength="40"')+
        select('account','Cuenta asociada',bankAccounts.map(a=>[a.id,a.name]),c?.accountId)
        +cardAppearance(c,'debit'),async f=>{
        const profile=debitProfile(c,{id:c?.id||E.uid(),name:cardText(f.name),bank:cardText(f.bank),
            brand:cardText(f.brand),level:cardText(f.level),accountId:f.account,...await cardStyle(f,c,'debit')},s.accounts);
        if(!profile.name||!profile.bank)throw Error('Ingresá el alias y el banco');
        delete profile.method;
        await promo.saveDebit(profile,{key:'current',revision});
        if(!fromPromos){selectedDebit=profile.id;selectedCard=null;go('Tarjetas');}
        return true;
    });
}

function changeCardKind(id,method) {
    const source=promo.instruments().find(c=>c.id===id&&c.method===method);
    if(!source || promo.instruments().some(c=>c.id===id&&c.method!==method))throw Error('Instrumento ambiguo o inexistente');
    assertUnusedCard(s,source,method);
    const toDebit=method==='credit';
    const eligible=s.accounts.filter(a=>!a.archived&&a.type!=='cash');
    if(toDebit&&!eligible.length)throw Error('Creá una cuenta bancaria o de ahorro antes de cambiar a débito');
    open(toDebit?'Cambiar a débito':'Cambiar a crédito',
        '<p>Esta corrección del tipo conserva el alias, el color y la ilustración de un instrumento sin operaciones.</p>'
        +(toDebit?select('account','Cuenta asociada',eligible.map(a=>[a.id,a.name])):
            fld('closing','Cierre habitual','number','','required min="1" max="31"')
            +fld('due','Vencimiento habitual','number','','required min="1" max="31"')
            +fld('limit','Límite informado','number','','required min="0" step="1"')),
        async f=>{
            assertUnusedCard(s,source,method);
            const next=structuredClone(s);
            const common={id,name:source.name,bank:source.bank,brand:source.brand,color:source.color,
                last4:lastDigits(source)||null,artwork:source.artwork||null,template:'auto'};
            const debit=toDebit?debitProfile(null,{...common,level:source.productCategory,accountId:f.account},next.accounts):null;
            if(toDebit)next.cards=next.cards.filter(c=>c.id!==id);
            else next.cards.push({...common,productCategory:source.level,closingDay:Number(f.closing),dueDay:Number(f.due),
                creditLimit:Number(f.limit),currentDebt:null,commercialStatus:'unconfirmed',status:'unconfirmed',statements:[]});
            await promo.moveDebitProfile(debit,id,guard=>commit(next,{guard}));
            selectedCard=toDebit?null:id;
            selectedDebit=toDebit?id:null;
            go('Tarjetas');
            return true;
        });
}

function refundDebit(id) {
    const {purchases}=debitActivity(s.transactions,id);
    const choices=purchases.filter(t=>!t.historical&&!t.voided);
    open('Registrar reintegro de débito',select('purchase','Compra',choices.map(t=>[t.id,`${D(t.date)} · ${t.description} · ${M(t.amount)}`]))
        +fld('amount','Importe acreditado','number','','required min="1" step="1"')
        +fld('date','Fecha efectiva','date',d,'required')
        +'<p>El reintegro se registra en la cuenta del cargo original.</p>',async f=>{
        if(f.date>d)throw Error('Fecha futura');
        const next=structuredClone(s);
        E.addMovement(next,{type:'income',promoAction:'refund',debitCardId:id,purchaseId:f.purchase,
            refundDestination:'bank',amount:Number(f.amount),date:f.date,description:'Reintegro de débito'});
        await commit(next);
        return true;
    });
}
function comparePurchase(){const v=E.overview(s,d);open('¿Con qué tarjeta me conviene pagar?',fld('amount','Precio antes de promociones','number','','required min="1" step="1"')+select('account','Cuenta para respaldo',accounts())+select('category','Categoría',s.categories.map(x=>[x,x]))+select('budget','Presupuesto asociado',[['','Sin presupuesto'],...v.budgets.map(b=>[b.id,b.name])])+fld('merchant','Comercio','text','')+fld('branch','Sucursal','text','')+fld('date','Fecha de compra','date',d,'required')+fld('time','Hora','time')+fld('wallet','Billetera digital','text')+promo.paymentFields()+select('planned','Medio previsto',[['','Comparar todos'],['cash','Efectivo'],['debit','Débito'],...promo.instruments().map(c=>[c.method+':'+c.id,c.name])]),async f=>{let amount=Number(f.amount),base={amount,date:f.date,type:'expense',accountId:f.account,category:f.category,budgetId:f.budget||undefined};let choices=[['cash','Efectivo'],['debit','Débito']].map(([instrumentId,label])=>({instrumentId,label,charge:amount,benefit:0,final:amount,t:base,w:[]}));for(let c of promo.instruments().filter(c=>c.method==='credit'||promo.canUseDebit(c))){let list=[null,...promo.list().filter(p=>P.eligible(p,c)&&(!f.merchant||P.merchantMatches(p,f.merchant)))];for(let p of list){let q=p?P.quote(s,p,c,{amount,date:f.date,category:f.category,merchant:f.merchant,branch:f.branch,time:f.time,wallet:f.wallet,...promo.paymentContext(f)}):{charge:amount,final:amount,benefit:0,valid:true,warnings:[]};if(!q.valid)continue;let t={...base,amount:q.charge,...(c.method==='credit'?{cardId:c.id,cardAction:'purchase'}:{accountId:c.accountId,debitCardId:c.id})};let w=[...q.warnings,...(c.method==='credit'?E.purchaseWarnings(s,t):[])];if(p&&!f.merchant)w.push('Confirmar comercio');choices.push({instrumentId:(c.method||'credit')+':'+c.id,label:c.name+(p?' · '+p.merchant:''),...q,t,w,credit:c.method==='credit'?E.cardLedger(s,c).available:null,cycle:c.method==='credit'?(()=>{try{return E.cycle(c,f.date).due}catch{return 'Sin confirmar'}})():null})}}for(let c of s.cards){for(let p of (s.promotions||[]).filter(p=>p.cardId===c.id&&(!p.merchant||P.norm(p.merchant)===P.norm(f.merchant)))){let q=E.promotionQuote(p,amount,f.date,f.category,s);if(!q.valid)continue;let t={...base,amount:q.charge,cardId:c.id,cardAction:'purchase'};choices.push({instrumentId:(c.method||'credit')+':'+c.id,label:c.name+' · '+p.merchant+' (registro anterior)',...q,t,w:['Verificar condiciones de promoción anterior',...E.purchaseWarnings(s,t)],credit:E.cardLedger(s,c).available,cycle:(()=>{try{return E.cycle(c,f.date).due}catch{return 'Sin confirmar'}})()})}}for(let x of choices){try{x.after=E.simulate(s,x.t,d);if(x.after.raw<0)x.w.push('Déficit de liquidez');if(x.after.cardUnbacked>0)x.w.push('Consumos sin respaldo');let b=v.budgets.find(b=>b.id===f.budget);if(b&&x.charge>E.budgetLeft(s,b))x.w.push('Supera el presupuesto asignado');if(f.date>d)x.w.push('Fecha futura: confirmar saldo y presupuesto ese día')}catch(e){x.w.push(e.message)}}const selected=choices.filter(x=>!f.planned||x.instrumentId===f.planned);
let best=selected.filter(x=>!x.w.length&&x.after).sort((a,b)=>a.final-b.final||a.charge-b.charge)[0];$('feedback').innerHTML=`<p><strong>${best?'Sugerencia condicionada: '+esc(best.label):'Ninguna opción segura con los datos actuales.'}</strong></p>`+selected.map(x=>`<div class="card"><strong>${esc(x.label)}</strong>${row('Cargo / respaldo necesario',M(x.charge))}${row('Beneficio potencial',M(x.benefit))}${row('Costo final potencial',M(x.final))}${x.remaining!=null?row('Tope de beneficio restante',M(x.remaining)):''}${x.purchaseRemaining!=null?row('Tope de compras restante',M(x.purchaseRemaining)):''}${x.credit!=null?row('Crédito calculado',M(x.credit))+row('Pago estimado',x.cycle):''}${x.after?row('Liquidez no comprometida posterior',M(x.after.safe))+row('Saldo bancario posterior',M(x.after.balance)):''}${x.w.map(w=>`<p class="bad">${esc(w)}</p>`).join('')}</div>`).join('')+'<p>No se registró ningún gasto. Las promociones no son garantía de beneficio.</p>';return false},'Comparar')}
function cardAction(a,id){if(a==='newcard'){open('Nueva tarjeta',fld('name','Nombre personalizado','text','','required')+fld('bank','Banco','text','','required')+fld('brand','Marca','text','')+fld('product','Tipo o producto','text','')+cardAppearance()+fld('cardAccount','Alias local de cuenta de tarjeta (no número bancario)','text','')+fld('limit','Límite','number','','required min="0" step="1"')+fld('closing','Cierre habitual','number','','required min="1" max="31"')+fld('due','Vencimiento habitual','number','','required min="1" max="31"'),async f=>{let x=structuredClone(s);x.cards.push({...await cardStyle(f),id:E.uid(),name:cardText(f.name),bank:cardText(f.bank),brand:cardText(f.brand),productCategory:cardText(f.product)||null,cardAccountId:cardText(f.cardAccount)||null,creditLimit:Number(f.limit),closingDay:Number(f.closing),dueDay:Number(f.due),currentDebt:null,reportedAvailable:null,commercialStatus:'unconfirmed',graceConditionsVerified:false,status:'unconfirmed',statements:[],lastUpdated:d});await commit(E.validate(x));return true});return}let c=s.cards.find(x=>x.id===id),optional=(n,l,v)=>fld(n,l,'number',v??'','min="0" step="1"');if(a==='cardedit'){open('Actualizar tarjeta',fld('name','Nombre','text',c.name)+fld('bank','Banco','text',c.bank||'','required')+fld('product','Tipo o producto','text',c.productCategory||'')+fld('brand','Marca','text',c.brand||'')+cardAppearance(c)+fld('cardAccount','Alias local de cuenta de tarjeta (mismo alias para titular y adicionales, no número bancario)','text',c.cardAccountId||'')+optional('limit','Límite',c.creditLimit)+optional('available','Disponible informado (vacío: desconocido)',c.reportedAvailable)+optional('opening','Saldo anterior al uso de la app (solo si no hay movimientos nuevos)',c.currentDebt)+fld('closing','Día cierre','number',c.closingDay??'','min="1" max="31"')+fld('due','Día vencimiento','number',c.dueDay??'','min="1" max="31"')+select('status','Estado comercial',[['active','Activa'],['blocked','Bloqueada'],['closed','Dada de baja'],['unconfirmed','Por verificar']])+optional('minimum','Mínimo de referencia',c.minimumPayment)+fld('next','Próximo vencimiento de saldo pendiente','date',c.nextDueDate||'')+`<label><input type="checkbox" name="verified" ${c.graceConditionsVerified?'checked':''}> Confirmé residuos y condiciones para evitar intereses</label>`,async f=>{let x=structuredClone(s),z=x.cards.find(k=>k.id===id),newOpening=f.opening===''?null:Number(f.opening);if(newOpening!==z.currentDebt&&x.transactions.some(t=>!t.voided&&!t.historical&&(t.cardId===id||t.obligationId===id||t.parentObligationId===id)))throw Error('Hay movimientos posteriores: no sobrescribas el saldo de apertura. Conciliá los cargos o pagos faltantes.');if((z.cardAccountId||null)!==(f.cardAccount||null)&&x.transactions.some(t=>!t.historical&&!t.voided&&t.cardId===id&&t.promotionScopeKey))throw Error('Ya existen compras con topes vinculados. No cambies el alias sin conciliar el historial de acumulación.');Object.assign(z,{...await cardStyle(f,c),name:cardText(f.name),bank:cardText(f.bank),brand:cardText(f.brand),productCategory:cardText(f.product)||null,cardAccountId:cardText(f.cardAccount)||null,creditLimit:Number(f.limit),reportedAvailable:f.available===''?null:Number(f.available),currentDebt:newOpening,closingDay:f.closing?Number(f.closing):null,dueDay:f.due?Number(f.due):null,commercialStatus:f.status,minimumPayment:f.minimum?Number(f.minimum):null,nextDueDate:f.next||null,graceConditionsVerified:!!f.verified,lastUpdated:d});if(f.verified&&newOpening===0)z.status='verified_zero';let ob=x.obligations.find(o=>o.id===id);if(newOpening!==null&&newOpening>0&&!ob)x.obligations.push({id,name:z.name+' · saldo anterior',amount:newOpening,dueDate:z.nextDueDate,kind:'extraordinary',essential:false,status:'pending',sourceId:id});if(ob&&newOpening!==null){ob.amount=newOpening;ob.dueDate=z.nextDueDate||ob.dueDate}await commit(E.validate(x));return true});$('f-status').value=c.commercialStatus||'unconfirmed';return}
if(a==='cardstatement'){open('Confirmar extracto',fld('cycle','Mes de cierre','month',d.slice(0,7),'required')+fld('due','Vencimiento real','date',c.nextDueDate||'','required')+optional('statement','Saldo del extracto',c.lastStatementBalance)+optional('required','Importe exigido para evitar financiación',c.requiredPayment)+optional('minimum','Pago mínimo vigente',null)+select('historicalMinimum','¿Ese mínimo ya se pagó antes del corte?',[['no','No'],['yes','Sí, está reflejado en apertura']]),async f=>{let x=structuredClone(s),z=x.cards.find(k=>k.id===id);let st={cycle:f.cycle,dueDate:f.due,statementBalance:f.statement===''?null:Number(f.statement),requiredPayment:f.required===''?null:Number(f.required),minimumPayment:f.minimum===''?null:Number(f.minimum),minimumCoveredAtOpening:f.historicalMinimum==='yes',confirmedAt:d,existingPaymentIds:x.transactions.filter(t=>t.cardId===id&&t.cardAction==='payment'&&!t.voided&&!t.historical).map(t=>t.id)};let l=E.cardLedger(x,z),known=l.buckets.filter(b=>b.cycle===st.cycle||b.opening).reduce((n,b)=>n+b.amount,0);if(st.requiredPayment!==null&&st.requiredPayment!==known&&!confirm('El importe exigido difiere del saldo registrado ('+M(known)+'). No se creará deuda duplicada. Conciliá la diferencia antes de asumir que el pago cubre el extracto. ¿Guardar referencia?'))return false;z.statements=(z.statements||[]).filter(t=>t.cycle!==st.cycle).concat(st);z.lastStatementBalance=st.statementBalance;z.requiredPayment=st.requiredPayment;if(st.minimumPayment!=null)z.minimumPayment=st.minimumPayment;z.lastUpdated=d;await commit(x);return true});return}
if(a==='cardrefund'){let choices=s.transactions.filter(t=>t.cardId===id&&t.cardAction==='purchase'&&!t.voided&&!t.historical);if(!choices.length){alert('No hay compras nuevas registradas para vincular el reintegro.');return}open('Registrar reintegro acreditado',select('purchase','Compra',choices.map(t=>[t.id,t.description+' · '+M(t.amount)]))+optional('amount','Importe acreditado','')+select('dest','Destino',[['bank','Cuenta bancaria'],['card','Tarjeta']])+select('account','Cuenta',accounts())+fld('date','Fecha real','date',d,'required'),async f=>{if(f.date>d)throw Error('Fecha futura');let x=structuredClone(s);E.addMovement(x,{type:'income',cardAction:'refund',cardId:id,purchaseId:f.purchase,refundDestination:f.dest,accountId:f.account,amount:Number(f.amount),date:f.date,description:'Reintegro acreditado · '+c.name});await commit(x);return true});return}
if(a==='cardfee'){open('Registrar cargo confirmado',optional('amount','Interés / comisión','')+fld('date','Fecha real','date',d,'required')+fld('description','Concepto','text','Comisión / interés'),async f=>{if(f.date>d)throw Error('Fecha futura');let x=structuredClone(s);E.addMovement(x,{type:'expense',cardAction:'purchase',cardId:id,cardFee:true,amount:Number(f.amount),date:f.date,description:f.description,category:'Intereses y comisiones'});await commit(x);return true});return}
if(a==='cardalerts'){open('Alertas visibles en la app',fld('closing','Días antes de cierre, separados por coma','text',(s.settings.cardClosingAlerts||[7,0]).join(','))+fld('due','Días antes de vencimiento','text',(s.settings.cardDueAlerts||[7,3,1,0]).join(',')),async f=>{let x=structuredClone(s),parse=v=>{let a=v.split(',').map(y=>Number(y.trim()));if(a.some(n=>!Number.isInteger(n)||n<0||n>31))throw Error('Usá días entre 0 y 31');return [...new Set(a)]};x.settings.cardClosingAlerts=parse(f.closing);x.settings.cardDueAlerts=parse(f.due);await commit(x);return true});return}
if(a==='promotion'){let p=(s.promotions||[]).find(x=>x.id===id)||{};open('Promoción manual',select('card','Tarjeta',s.cards.map(c=>[c.id,c.name]))+fld('merchant','Comercio','text',p.merchant||'','required')+select('category','Categoría (opcional)',[['','Todas'],...s.categories.map(x=>[x,x])])+select('type','Tipo',[['discount','Descuento directo'],['rebate','Reintegro posterior']])+fld('percent','Porcentaje','number',p.percent??'','required min="0" max="100" step="0.01"')+optional('cap','Tope por compra',p.perPurchaseCap)+optional('monthly','Tope mensual',p.monthlyCap)+optional('acc','Beneficio acumulado del mes (externo a la app)',p.accumulatedBenefit)+optional('min','Compra mínima',p.minimumPurchase)+fld('start','Inicio','date',p.startDate||'')+fld('end','Fin','date',p.endDate||'')+fld('days','Días (0 domingo, 6 sábado; separados por coma)','text',(p.days||[]).join(','))+fld('credit','Acreditación estimada','date',p.expectedCreditDate||'')+fld('conditions','Condiciones','text',p.conditions||'')+select('status','Estado',[['active','Activa'],['inactive','Inactiva']]),async f=>{let x=structuredClone(s),num=k=>f[k]===''?null:Number(f[k]),z={id:p.id||E.uid(),cardId:f.card,merchant:f.merchant,category:f.category,type:f.type,percent:Number(f.percent),perPurchaseCap:num('cap'),monthlyCap:num('monthly'),accumulatedBenefit:num('acc')||0,accumulatedMonth:d.slice(0,7),minimumPurchase:num('min')||0,startDate:f.start||null,endDate:f.end||null,days:f.days?f.days.split(',').map(Number):[],expectedCreditDate:f.credit||null,conditions:f.conditions,status:f.status};if(z.days.some(n=>!Number.isInteger(n)||n<0||n>6)||z.startDate&&z.endDate&&z.startDate>z.endDate)throw Error('Vigencia inválida');x.promotions=(x.promotions||[]).filter(t=>t.id!==z.id).concat(z);await commit(E.validate(x));return true});if(p.id){$('f-card').value=p.cardId;$('f-category').value=p.category||'';$('f-type').value=p.type;$('f-status').value=p.status}return}}

function migrationBudgetReviews(){
    const pending=s.budgets.filter(b=>b.overlapReview||b.baselineReview&&!b.archived);
    const daily=Object.entries(s.planning?.dailyBudgets||{}).filter(([,b])=>b.baselineReview);
    if(!pending.length&&!daily.length)return '';
    return card('Revisión de presupuestos importados',pending.map(b=>
        row(b.name,b.period,b.overlapReview?'Posible solapamiento':'Consumo de apertura por confirmar')
        +btn('Revisar presupuesto','budget-review',b.id)).join('')
        +daily.map(([month])=>row('Límite cotidiano conjunto',month,'Consumo incluido por confirmar')+btn('Revisar límite','daily-plan',month)).join(''));
}

function baselineMovements(book,period,asOf,match,included){
    const list=book.transactions.filter(t=>t.date?.slice(0,7)===period&&t.date<=asOf&&match(t));
    if(!list.length)return '';
    return '<details><summary>Movimientos disponibles para incluir en la línea de base</summary>'
        +list.map((t,i)=>`<label><input type="checkbox" name="base-${i}" ${included.includes(t.id)?'checked':''}>
            ${esc(D(t.date))} · ${esc(t.description||t.category||'Movimiento')} · ${esc(M(t.amount))}</label>`).join('')
        +'</details>';
}

function openDailyEssential(){
    open('Esencial diario',fld('essential','Importe diario para necesidades básicas','number',s.settings.essentialDaily??0,'required min="0" step="1"')
        +'<p>Esta referencia usa el máximo autorizado y la liquidez real del periodo.</p>',async f=>{
        const next=structuredClone(s);
        next.settings.essentialDaily=Number(f.essential);
        await commit(next);
        return true;
    },'Guardar');
}

function openDailyReplan(){
    const x=spendingPosition(s,d), initial=Math.min(x.liquidity,x.essential.need);
    let preview=null;
    open('Replanificar gasto cotidiano',
        row('Liquidez para gasto cotidiano',M(x.liquidity),'Hasta '+D(x.liquidityHorizon))
        +row('Exceso del presupuesto mensual original',M(Math.max(0,-x.original.max)))
        +fld('ideal','Ideal del nuevo plan','number',initial,'required min="0" step="1"')
        +fld('max','Máximo del nuevo plan','number',initial,'required min="0" step="1"')
        +'<div id="daily-replan-preview" aria-live="polite"></div>',async f=>{
            const ideal=Number(f.ideal),max=Number(f.max);
            if(preview?.source===s&&preview.date===d&&preview.ideal===ideal&&preview.max===max){
                await commit(preview.next);
                return true;
            }
            const next=prepareDailyReplan(s,d,{ideal,max});
            const plan=spendingPosition(next,d);
            $('daily-replan-preview').innerHTML=row('Ideal autorizado hoy',M(plan.today.ideal))
                +row('Máximo autorizado hoy',M(plan.today.max))
                +row('Máximo autorizado esta semana',M(plan.week.max))
                +row('Déficit de liquidez para esenciales',M(plan.essential.liquidityShortfall));
            preview={source:s,date:d,ideal,max,next};
            $('submit').textContent='Confirmar replanificación';
            return false;
        },'Ver vista previa');
    $('daily-replan-preview').parentElement.addEventListener('input',function reset(event){
        if(!$('daily-replan-preview')){event.currentTarget.removeEventListener('input',reset);return;}
        preview=null;
        $('submit').textContent='Ver vista previa';
        $('daily-replan-preview').textContent='';
    });
}

function openDailyPlan(period=d.slice(0,7)){
    const prior=s.planning?.dailyBudgets?.[period];
    const captured=new Map((prior?.baselineMovements||[]).map(t=>[t.id,t.amount]));
    const initialSelection=new Set(captured.size?captured.keys():prior?.includedMovementIds||[]);
    const originalDate=prior?.asOf||d;
    const initialKnown=[...captured.values()].reduce((n,v)=>n+v,0);
    let budgets=[],postings=[],preview=null,categoryPeriod;
    const budgetList=()=>[...$('daily-plan-categories').querySelectorAll('input:checked')].map(i=>i.value);
    const selectedList=()=>[...$('daily-plan-postings').querySelectorAll('input:checked')].map(i=>i.value);
    function refreshLists({initial=false}={}){
        const target=$('f-period').value;
        const asOf=$('f-asOf').value;
        if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(target))return;
        const usableDate=F.validDay(asOf)&&asOf.startsWith(target)?asOf:target===d.slice(0,7)?d:target+'-01';
        const oldPostings=initial?initialSelection:new Set(selectedList());
        budgets=E.budgetView(s,usableDate);
        if(categoryPeriod!==target){
            const preselected=initial&&Array.isArray(prior?.budgetIds)?prior.budgetIds:null;
            $('daily-plan-categories').innerHTML=budgets.filter(isDaily).map(b=>
                `<label><input type="checkbox" value="${esc(b.id)}" ${preselected==null||preselected.includes(b.id)?'checked':''}> ${esc(b.name)}</label>`).join('')
                ||'<p>Clasificá los presupuestos que quieras incluir como cotidianos.</p>';
            categoryPeriod=target;
        }
        const eligible=dailyPostings(s,budgets,usableDate,{budgetIds:budgetList()});
        postings=[...eligible].sort((a,b)=>b.date.localeCompare(a.date));
        const newPlan=!prior||target!==period;
        $('daily-plan-postings').innerHTML=postings.map(t=>
            `<label><input type="checkbox" value="${esc(t.id)}" ${oldPostings.has(t.id)||initial&&newPlan?'checked':''}>
                ${esc(D(t.date))} · ${esc(t.description||t.category||'Movimiento')} · ${esc(M(t.amount))}</label>`).join('')||
            '<p>Sin movimientos elegibles hasta la fecha de referencia.</p>';
    }

    open('Editar planificación cotidiana',fld('period','Mes','month',period,'required')
        +select('mode','Alcance',[['month','Total mensual'],['remaining','Restante desde una fecha']],prior?.remaining||!prior?'remaining':'month')
        +fld('asOf','Fecha de referencia','date',originalDate)
        +select('end','Horizonte de distribución',[['income','Próximo cobro o fin de mes'],['month','Fin de mes']],prior?.endMode||'income')
        +fld('ideal','Ideal inicial','number',prior?.ideal??'','required min="0" step="1"')
        +fld('max','Máximo inicial','number',prior?.max??'','required min="0" step="1"')
        +'<fieldset><legend>Categorías incluidas</legend><div id="daily-plan-categories"></div></fieldset>'
        +'<details><summary>Consumo ya contemplado</summary><div class="actions">'
        +'<button type="button" id="daily-all">Seleccionar todos</button><button type="button" id="daily-none">Deseleccionar todos</button>'
        +'<button type="button" id="daily-now">Crear presupuesto restante desde este momento</button></div>'
        +fld('before','Fecha y hora de selección (Asunción)','datetime-local')
        +'<button type="button" id="daily-before">Seleccionar movimientos anteriores</button><div id="daily-plan-postings"></div>'
        +fld('baseline','Consumo anterior sin movimiento vinculado','number',prior?.baselineReview?'':Math.max(0,(prior?.spentAtPlan||0)-initialKnown),'min="0" step="1"')
        +select('baselineMode','Importes de los movimientos',[['keep','Conservar importes de la línea de base existente'],['current','Tomar importes actuales']],prior?.baselineReview?'current':'keep')+'</details>'
        +(prior?.baselineReview?'<p>Revisá los movimientos incluidos antes de confirmar un nuevo punto de partida.</p>':'')
        +'<div id="daily-plan-preview" aria-live="polite"></div>',async f=>{
            const ideal=+f.ideal,max=+f.max,remaining=f.mode==='remaining',budgetIds=budgetList(),ids=selectedList();
            if(!F.isAmount(ideal)||!F.isAmount(max)||max<ideal)throw Error('El máximo debe ser igual o superior al ideal');
            if(!budgetIds.length&&budgets.some(isDaily))throw Error('Seleccioná al menos un presupuesto cotidiano');
            if(remaining&&(!F.validDay(f.asOf)||!f.asOf.startsWith(f.period)||f.asOf>d))throw Error('La fecha de referencia debe corresponder al mes indicado');
            const extra=remaining?+(f.baseline||0):0;
            if(!F.isAmount(extra))throw Error('Consumo anterior inválido');
            const signature=JSON.stringify([f,budgetIds,ids]);
            if(preview?.signature===signature&&preview.source===s){
                await commit(preview.next);return true;
            }
            const createdAt=new Date().toISOString();
            const next=structuredClone(s),planning=(next.planning??={}),limits=(planning.dailyBudgets??={});
            const record={ideal,max,remaining,endMode:f.end,budgetIds,createdAt,baselineVersion:2};
            if(remaining){
                const baselineMovements=postings.filter(t=>ids.includes(t.id)&&t.date<=f.asOf).map(t=>({
                    id:t.id,amount:f.baselineMode==='keep'&&f.asOf===originalDate?(captured.get(t.id)??t.amount):t.amount
                }));
                Object.assign(record,{asOf:f.asOf,baselineMovements,includedMovementIds:baselineMovements.map(t=>t.id),
                    spentAtPlan:extra+baselineMovements.reduce((n,t)=>n+t.amount,0),baselineReview:false});
            }
            limits[f.period]=record;
            const previewDate=f.period===d.slice(0,7)?d:record.asOf||f.period+'-01';
            const x=spendingPosition(next,previewDate);
            $('daily-plan-preview').innerHTML='<h3>Vista previa de la planificación</h3>'
                +row('Fecha de referencia',D(record.asOf||f.period+'-01'))
                +row('Consumo incluido',M(record.spentAtPlan||0),(record.baselineMovements?.length||0)+' movimientos')
                +row('Consumo posterior',M(x.totals?.consumed??0))
                +row('Ideal restante',M(x.budgetIdeal))+row('Máximo restante',M(x.budgetMax))
                +row('Máximo diario orientativo',M(x.today.max))+row('Máximo semanal orientativo',M(x.week.max))
                +row('Horizonte',D(x.through),x.remainingDays+' días');
            preview={signature,next,source:s};
            $('submit').textContent='Confirmar planificación';
            $('daily-plan-preview').scrollIntoView({block:'nearest'});
            return false;
        },'Ver vista previa');
    refreshLists({initial:true});
    const fields=$('daily-plan-preview').parentElement, editor=$('daily-plan-preview');
    const edit=event=>{
        if($('daily-plan-preview')!==editor){fields.removeEventListener('input',edit);return;}
        preview=null;
        $('submit').textContent='Ver vista previa';
        $('daily-plan-preview').textContent='';
        if(event.target.id==='f-period'||event.target.id==='f-asOf'||event.target.closest('#daily-plan-categories'))refreshLists();
    };
    fields.addEventListener('input',edit);
    const timestamp=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Asuncion',dateStyle:'short',timeStyle:'medium'});
    const selectPostings=predicate=>{
        const match=new Set(postings.filter(predicate).map(t=>t.id));
        for(const input of $('daily-plan-postings').querySelectorAll('input'))input.checked=match.has(input.value);
        $('daily-plan-postings').dispatchEvent(new Event('input',{bubbles:true}));
    };
    $('daily-all').onclick=()=>selectPostings(()=>true);
    $('daily-none').onclick=()=>selectPostings(()=>false);
    $('daily-before').onclick=()=>{
        const limit=$('f-before').value;
        if(!limit)return;
        selectPostings(t=>t.date<limit.slice(0,10)||t.date===limit.slice(0,10)&&t.createdAt&&
            Number.isFinite(Date.parse(t.createdAt))&&timestamp.format(new Date(t.createdAt)).replace(' ','T')<limit);
    };
    $('daily-now').onclick=()=>{
        $('f-period').value=d.slice(0,7);
        $('f-mode').value='remaining';
        $('f-asOf').value=d;
        $('f-baseline').value=0;
        $('f-baselineMode').value='current';
        refreshLists();
        selectPostings(()=>true);
    };
}

function openBudgetReview(id){
    const b=s.budgets.find(b=>b.id===id);
    if(!b)throw Error('No se encontró el presupuesto');
    const parent=s.budgets.find(x=>x.id===b.overlapReview);
    const asOf=b.remainingPlanAsOf||b.period+'-01';
    const match=t=>budgetTransaction(s,b,t);
    const list=s.transactions.filter(t=>t.date?.slice(0,7)===b.period&&t.date<=asOf&&match(t));
    open('Revisar presupuesto importado',row(b.name,b.period,'Fecha del plan '+D(asOf))
        +(parent?select('overlap','Relación con '+parent.name,[['component','Es un componente del agregado'],['independent','Es una partida independiente']]):'')
        +fld('ideal','Ideal restante','number',b.remainingIdeal??b.amount,'required min="0" step="1"')
        +fld('max','Máximo restante','number',b.remainingMax??b.maxAmount??b.amount,'required min="0" step="1"')
        +fld('baseline','Consumo previo incluido','number',b.spentAtPlan??0,'min="0" step="1"')
        +baselineMovements(s,b.period,asOf,match,b.includedMovementIds||[])
        +select('basis','Confirmar consumo previo',[['value','Usar el importe'],['ids','Usar movimientos seleccionados']]),async f=>{
            const next=structuredClone(s),item=next.budgets.find(x=>x.id===id);
            if(!F.isAmount(+f.ideal)||!F.isAmount(+f.max)||+f.max<+f.ideal)throw Error('Confirmá los límites ideal y máximo');
            const included=list.filter((t,i)=>f['base-'+i]);
            const baseline=f.basis==='ids'?(b.spent||0)+included.reduce((n,t)=>n+t.amount,0):+f.baseline;
            if(!F.isAmount(baseline))throw Error('Consumo previo inválido');
            Object.assign(item,{remainingPlanAsOf:asOf,remainingIdeal:+f.ideal,remainingMax:+f.max,spentAtPlan:baseline,
                includedMovementIds:f.basis==='ids'?included.map(t=>t.id):null,baselineReview:false});
            if(parent){
                if(f.overlap==='component'){
                    item.componentOf=parent.id;item.archived=true;
                    const target=next.budgets.find(x=>x.id===parent.id);
                    target.componentCategories=[...new Set([...(target.componentCategories||[]),item.category||item.name])];
                }
                delete item.overlapReview;
            }
            await commit(next);return true;
        });
}

function archivedBudgetRows(){
    const month=d.slice(0,7);
    const entries=s.budgets.filter(b=>b.archived||budgetArchived(s,b,month));
    return entries.map(b=>row(b.name,M(E.spent(s,b)),b.period+(b.componentOf?' · Componente de otro presupuesto':
        s.planning?.archivedBudgetSeries?.[b.seriesId||b.id]?' · Serie archivada':' · Periodo archivado'))
        +btn('Ver gastos','budget-expenses',b.id)+(b.componentOf?'':btn('Administrar','budget',b.id))).join('')||'<p>Sin presupuestos archivados.</p>';
}

function budgetActions(b){
    if(!b||b.componentOf)return '';
    const series=b.seriesId||b.id, recurring=s.budgets.some(x=>(x.seriesId||x.id)===series&&!x.oneOff&&!x.monthOverride);
    const id=JSON.stringify([b.id,b.period,series]);
    const seriesArchived=s.planning?.archivedBudgetSeries?.[series];
    const stored=s.budgets.find(x=>x.id===b.id);
    return '<div class="actions">'+(stored?.archived?btn('Reactivar este mes','budget-unarchive',id):
        !seriesArchived?btn('Archivar este mes','budget-archive',id):'')
        +(seriesArchived?btn('Reactivar serie recurrente','budget-resume-series',id):recurring?btn('Archivar serie recurrente','budget-archive-series',id):'')
        +(stored&&!budgetDeletionBlocked(s,stored)?btn('Eliminar presupuesto','budget-delete',id):'')+'</div>';
}

async function manageBudget(action,value){
    const [id,period,key]=JSON.parse(value);
    const current=s.budgets.find(b=>b.id===id), projected=E.budgetView(s,period+'-01').find(b=>b.id===id);
    const b=current||projected;
    if(!b||b.componentOf||b.period!==period||(b.seriesId||b.id)!==key)throw Error('Presupuesto no disponible');
    if(action==='budget-delete'&&(!current||budgetDeletionBlocked(s,current)))throw Error('Este presupuesto tiene vínculos. Podés archivarlo.');
    if(action==='budget-delete'&&!confirm('¿Eliminar este presupuesto sin vínculos?'))return;
    if(action==='budget-archive'&&!confirm('¿Archivar este presupuesto para '+period+'?'))return;
    if(action==='budget-archive-series'&&!confirm('¿Archivar toda la serie desde el mes actual?'))return;
    const next=structuredClone(s), index=next.budgets.findIndex(b=>b.id===id);
    if(action==='budget-delete')next.budgets.splice(index,1);
    if(action==='budget-archive'){
        if(index===-1)next.budgets.push({...b,archived:true,oneOff:true,monthOverride:true});
        else next.budgets[index].archived=true;
    }
    if(action==='budget-unarchive'&&index>=0)delete next.budgets[index].archived;
    if(action==='budget-archive-series'){
        const planning=next.planning??={};
        planning.archivedBudgetSeries={...planning.archivedBudgetSeries,[key]:d.slice(0,7)};
    }
    if(action==='budget-resume-series'&&Object.hasOwn(next.planning?.archivedBudgetSeries||{},key))delete next.planning.archivedBudgetSeries[key];
    await commit(next);
    $('modal').close();
}

function editBudget(id){
    const b=E.budgetView(s,d).find(x=>x.id===id)||s.budgets.find(x=>x.id===id);
    if(b&&budgetArchived(s,b,d.slice(0,7))||b?.archived){
        open('Presupuesto archivado',row(b.name,M(E.spent(s,b)),b.period)+budgetActions(b),null);
        return;
    }
    open('Presupuesto',fld('name','Categoría','text',b?.name||'','required')+fld('period','Periodo','month',b?.period||d.slice(0,7),'required')
        +select('class','Clasificación',Object.entries(budgetTypes),b?budgetType(b):'fixed')
        +select('mode','Alcance',[['series','Serie mensual'],['month','Solo este mes'],['remaining','Restante desde una fecha']],b?.remainingPlanAsOf?'remaining':b?.oneOff?'month':'series')
        +fld('asOf','Fecha de creación del restante','date',b?.remainingPlanAsOf||d)
        +fld('amount','Ideal','number',b?.remainingIdeal??b?.idealAmount??'','required min="0"')+fld('max','Máximo','number',b?.remainingMax??b?.maxAmount??'','required min="0"')
        +fld('end','Último mes de la serie','month',b?.endMonth||'')+budgetActions(b),async f=>{
            const next=structuredClone(s), key=b?.seriesId||E.uid();
            const prior=next.budgets.find(x=>(x.seriesId||x.id)===key&&x.period===f.period);
            const x={...prior,seriesId:key,id:prior?.id||(b||f.mode!=='series'?key+':'+f.period:key),name:f.name,period:f.period,protected:true,spendingClass:f.class,
                endMonth:f.end||null,monthOverride:f.mode!=='series',oneOff:f.mode!=='series',amount:+f.amount,monthlyAmount:+f.amount,idealAmount:+f.amount,maxAmount:+f.max,
                remainingIdeal:null,remainingMax:null,remainingPlanAsOf:null};
            if(f.mode==='remaining'){
                if(!F.validDay(f.asOf)||!f.asOf.startsWith(f.period)||f.asOf>d)throw Error('La fecha debe corresponder al mes indicado');
                const included=next.transactions.filter(t=>t.date<=f.asOf&&budgetTransaction(next,x,t));
                const samePlan=prior?.remainingPlanAsOf===f.asOf;
                Object.assign(x,{remainingIdeal:+f.amount,remainingMax:+f.max,remainingPlanAsOf:f.asOf,
                    spentAtPlan:samePlan?prior.spentAtPlan:(x.spent||0)+included.reduce((n,t)=>n+t.amount,0),
                    includedMovementIds:samePlan?prior.includedMovementIds:included.map(t=>t.id)});

            }
            if(prior && x.oneOff && !prior.oneOff && !prior.monthOverride){
                const month=E.nextMonth(f.period);
                if(!next.budgets.some(v=>(v.seriesId||v.id)===key&&v.period===month))
                    next.budgets.push({...prior,seriesId:key,id:key+':'+month,period:month,spent:0,amount:prior.monthlyAmount??prior.amount,remainingPlanAsOf:null,protectUntil:E.monthDate(month,prior.reserveDay||31)});
            }
            if(prior)Object.assign(prior,x);else next.budgets.push(x);
            await commit(next);return true;
        });
}
function salary(selected){
    const candidates=E.salaryDebitOptions(s,d);
    const expected=E.incomes(s,d,E.addDays(d,90),{includePending:true,includeSettled:true})
        .filter(i=>i.id===selected?.id||i.remaining&&!i.review||i.receiptIds.some(id=>s.transactions.some(t=>t.id===id&&E.canReconcileSalaryReceipt(t))));
    const existing=s.transactions.filter(E.canReconcileSalaryReceipt).reverse();
    open('Sueldo y descuentos confirmados',
        '<p>Marcá únicamente las cuotas que aparecen descontadas en el comprobante. Si la acreditación ya está registrada, seleccionala para conciliarla sin cambiar el saldo bancario.</p>'
        +select('existing','Acreditación',[['','Registrar una acreditación nueva'],...existing.map(t=>[t.id,
            [D(t.date),t.description||'Ingreso',incomeDestination(t),M(t.amount)].join(' · ')])])
        +select('basis','Base del importe',[['net','Acreditación efectiva'],['gross','Antes de préstamos']])
        +fld('amount','Importe confirmado','number','','min="0" step="1"')
        +select('account','Cuenta',accounts(),selected?.accountId)
        +select('income','Ingreso previsto asociado',[['','Sin asociar'],...expected.map(x=>[x.id,x.name+' '+x.date])],selected?.id)
        +fld('date','Fecha efectiva','date',d,'required')
        +candidates.map((o,i)=>`<label><input type="checkbox" name="sel${i}"> ${esc(o.name)} · ${esc(D(o.dueDate)||'Sin vencimiento')}</label>`
            +fld('amt'+i,'Descuento confirmado','number',o.remaining,'min="0" step="1"')).join(''),async f=>{
            if(f.date>d)throw Error('Fecha futura');
            if(!f.existing&&f.amount==='')throw Error('Indicá el importe acreditado');
            const debits=candidates.flatMap((o,i)=>f['sel'+i]?[{obligationId:o.id,amount:Number(f['amt'+i]),
                description:o.name+' · descuento confirmado'}]:[]);
            const next=E.recordSalary(s,{amount:Number(f.amount),amountMode:f.basis,
                date:f.date,accountId:f.account,incomeId:f.income||undefined,existingMovementId:f.existing||undefined,
                description:'Sueldo antes de descuentos confirmados'},debits);
            if(f.existing&&!confirm('¿Conciliar la acreditación con las cuotas seleccionadas? El saldo de la cuenta se conserva.'))return false;
            await commit(next);
            return true;
        });
    $('f-income').addEventListener('change', event=>{
        if($('f-existing').value)return;
        const target=expected.find(i=>i.id===event.target.value)?.accountId;
        if(s.accounts.some(a=>a.id===target&&!a.archived))$('f-account').value=target;
    });
    $('f-existing').addEventListener('change', event=>{
        const movement=existing.find(t=>t.id===event.target.value);
        for(const field of ['basis','amount','account','date'])$('f-'+field).disabled=!!movement;
        if(movement){
            $('f-amount').value=movement.amount;
            $('f-account').value=movement.accountId;
            $('f-date').value=movement.date;
            $('f-basis').value='net';
            const linked=expected.find(i=>i.receiptIds.includes(movement.id));
            if(linked)$('f-income').value=linked.id;
        }else{
            $('f-amount').value='';
            $('f-date').value=d;
            $('f-income').dispatchEvent(new Event('change'));
        }
    });
}
async function act(a,id){
if(a==='income-filter'){incomeFilter=id;render();return}
if(a==='income-link'||a==='income-review'){reconcileIncome(a,id);return}
if(a==='budget-filter'){showArchivedBudgets=!showArchivedBudgets;render();return}
if(['budget-archive','budget-unarchive','budget-archive-series','budget-resume-series','budget-delete'].includes(a))return manageBudget(a,id);
if(a==='daily-essential'){openDailyEssential();return}
if(a==='daily-replan'){openDailyReplan();return}
if(a==='daily-plan'){openDailyPlan(id||d.slice(0,7));return}
if(a==='budget-review'){openBudgetReview(id);return}
if(a==='tx-history'){go('Movimientos');return}
if(a==='budget-expenses'){
    const b=E.budgetView(s,d).find(x=>x.id===id)||s.budgets.find(x=>x.id===id);
    if(!b)throw Error('No se encontró el presupuesto');
    const tx=s.transactions.filter(t=>budgetTransaction(s,b,t));
    const detail=s.budgets.filter(x=>x.componentOf===id).map(x=>row(x.name,M(E.spent(s,x)),'Componente del mismo presupuesto')).join('');
    open('Gastos · '+b.name,detail+(tx.map(t=>workspace.transactionRow(t)).join('')||'<p>Sin movimientos vinculados.</p>'),null);
    return;
}
if(a==='spending-details'){open('Gasto disponible',spendingBreakdown(),null);return}

if(a.startsWith('plan-'))return planner.action(a,id);
if(a.startsWith('report-'))return reports.action(a);
if(a==='wallet-filter'){walletFilter=id;render();document.querySelector(`[data-act="wallet-filter"][aria-pressed="true"]`)?.focus();return}
if(a==='card-detail'){selectedCard=id;selectedDebit=null;go('Tarjetas');return}
if(a==='debit-detail'){selectedDebit=id;selectedCard=null;go('Tarjetas');return}
if(a==='debit-convert'||a==='credit-convert'){changeCardKind(id,a==='debit-convert'?'debit':'credit');return}
if(a==='debit-edit'){openDebitEditor(id);return}
if(a==='debit-refund'){refundDebit(id);return}
if(a==='debit-buy'){
    const instrument=promo.instruments().find(c=>c.method==='debit'&&c.id===id);
    if(!promo.canUseDebit(instrument))throw Error('Elegí una cuenta bancaria activa');
    movement('expense',{account:instrument.accountId,debit:id});return;
}
if(a==='cycle-correct'){
    const t=s.transactions.find(t=>t.id===id);
    if(!t)throw Error('Compra no disponible');
    open('Corregir ciclo de tarjeta',row(t.description||'Compra',M(t.amount),t.cardCycle)
        +fld('cycle','Ciclo correcto según el extracto','month',t.cardCycle,'required'),async f=>{
            await commit(E.correctPurchaseCycle(s,id,f.cycle,d));
            return true;
        });
    return;
}
if(a==='card-buy'){movement('expense',{card:id});return}
if(a==='accounts'||a==='appearance'||a==='pending'||a==='tx-edit'||a==='tx-revert'||a.startsWith('loan-')||
   /^(account-|ob-|goal-|sub-|calendar-|task-)/.test(a)) return workspace.action(a,id);
if(a==='movement-duplicate'){openMovementDuplicate(id);return}
if(a==='history-state'){movementState=id;render();return}
if(a==='history-type'){movementType=id;render();return}
if(a==='projection-scenario'){projectionScenario=id;render();return}
if(a==='projection'){projectionDays=Number(id);render();return}if(a==='promos'){tab='Promociones';render();return}if(a==='promo-detail'&&tab==='Calendario'){tab='Promociones';render()}if(a.startsWith('promo-'))return promo.action(a,id);if(a==='cards'){selectedCard=selectedDebit=null;go('Tarjetas');return}if(['newcard','cardedit','cardstatement','promotion','cardrefund','cardalerts','cardfee'].includes(a)){cardAction(a,id);return}if(a==='tab'){if(id==='Tarjetas')selectedCard=selectedDebit=null;if(id==='Obligaciones')return workspace.action('ob-list');go(id);return}if(a==='expense'||a==='income'||a==='transfer'){movement(a,{account:id||undefined});return}if(a==='salary'){salary(id?incomeRows().find(i=>i.id===id):undefined);return}if(a==='simulate'){comparePurchase();return}if(a==='recommend'||a==='debts'||a==='calendar'||a==='goals'||a==='expected'||a==='subscriptions'||a==='settings'){tab={recommend:'Recomendaciones',debts:'Deudas',calendar:'Calendario',goals:'Objetivos',expected:'Ingresos previstos',subscriptions:'Suscripciones',settings:'Configuración'}[a];render();return}if(a==='pay'||a==='payrec'){let o=getOb(id);if(o){const amount=a==='payrec'?(E.recommend(s,d).find(x=>x.id===id)?.recommended??0):o.remaining;if(amount)movement('expense',{ob:id,amount,name:o.name})}return}if(a==='receive'){
    const i=pendingIncome().find(x=>x.id===id);
    if(i){
        const account=s.accounts.find(a=>a.id===i.accountId&&!a.archived);
        movement('income',{inc:id,amount:i.remaining,name:i.name,account:account?.id});
    }
    return;
}
if(a==='newincome'){openExpectedIncome();return}
if(a==='income-target'){openIncomeDestination(id);return}
if(a==='reserve'||a==='reservegoal'){let o=a==='reserve'?getOb(id):s.goals.find(g=>g.id===id);if(o)open('Reserva virtual',fld('amount','Importe','number',o.remaining??o.amount??'','required min="1"')+select('account','Cuenta de respaldo',destinationOptions())+fld('date','Fecha de asignación','date',d,'required'),async f=>{let c=structuredClone(s);E.reserve(c,o.obligationId||id,Number(f.amount),o.name);
const r=c.reserves.find(r=>!r.released&&r.targetId===(o.obligationId||id));Object.assign(r,{accountId:f.account||null,date:f.date});
if(f.account&&c.reserves.filter(v=>!v.released&&v.accountId===f.account).reduce((n,v)=>n+E.effectiveReserve(c,v),0)>E.accountBalance(c,f.account)&&!confirm('Las reservas asignadas exceden el saldo de la cuenta. ¿Guardar la necesidad sin financiar?'))return false;let v=E.overview(c,d);if(v.raw<0&&!confirm('La reserva deja un déficit. ¿Continuar?'))return false;await commit(c);return true});return}if(a==='release'||a==='undo'||a==='used'){let c=structuredClone(s);if(a==='release')c.reserves.find(r=>r.id===id).released=true;if(a==='undo'){if(!confirm('¿Anular este movimiento? Podés registrarlo de nuevo con los datos correctos.'))return;E.undo(c,id)}if(a==='used')c.subscriptions.find(x=>x.id===id).lastUsedDate=d;await commit(c);return}if(a==='editob'||a==='obligation'){let o=a==='editob'?getOb(id):null;open('Obligación',fld('name','Concepto','text',o?.name||'','required')+fld('amount','Importe total','number',o?.amount||'','required min="1"')+fld('due','Vencimiento (vacío: a acordar)','date',o?.dueDate||'')+select('essential','Prioridad',[['yes','Esencial'],['no','Negociable']]),async f=>{let c=structuredClone(s),x={...o,id:o?.id||E.uid(),name:f.name,amount:Number(f.amount),dueDate:f.due||null,essential:f.essential==='yes',kind:o?.kind||'extraordinary',status:'pending'};if(x.amount<E.paid(c,x.id))throw Error('Menor que pagos registrados');let i=c.obligations.findIndex(z=>z.id===x.id);if(i<0)c.obligations.push(x);else c.obligations[i]=x;await commit(c);return true});if(o)$('f-essential').value=o.essential?'yes':'no';return}if(a==='budget'||a==='newbudget'){editBudget(id);return}if(a==='goal'){let g=s.goals.find(x=>x.id===id);open('Objetivo',fld('name','Nombre','text',g.name)+fld('amount','Monto objetivo','number',g.amount??''),async f=>{let c=structuredClone(s),x=c.goals.find(x=>x.id===id);x.name=f.name;x.amount=f.amount?Number(f.amount):null;await commit(c);return true});return}if(a==='account'||a==='buffer'||a==='category'){open('Configuración',a==='buffer'?fld('amount','Colchón','number',s.settings.safetyBuffer||0,'required min="0"'):fld('name','Nombre','text','','required')+(a==='category'?'':fld('amount','Importe','number',0,'required min="0"')),async f=>{let c=structuredClone(s);if(a==='buffer')c.settings.safetyBuffer=Number(f.amount);if(a==='category'&&!c.categories.includes(f.name))c.categories.push(f.name);if(a==='account')c.accounts.push({id:E.uid(),name:f.name,openingBalance:Number(f.amount)});await commit(c);return true});return}if(a==='import'){$('import').click();return}if(a==='demo'){await loadDemo();return}if(a==='export'){download(JSON.stringify(s,null,2),'respaldo-finanzas-v2.json','application/json');return}if(a==='csv'){const q=x=>'"'+String(x??'').replace(/^(?:[\s\uFEFF]*[=+@-]|[\t\r\n])/,"'$&").replaceAll('"','""')+'"';download('\ufeff'+['fecha,tipo,concepto,importe,historico,anulado',...s.transactions.map(t=>[t.date,t.type,t.description||t.name,t.amount,t.historical,t.voided].map(q).join(','))].join('\n'),'movimientos.csv','text/csv');return}if(a==='restore'){let old=await read('previous');if(old&&confirm('¿Restaurar el respaldo anterior y sustituir los datos actuales?'))await commit(Plan.migrate(old),{backup:true});return}if(a==='reset'&&confirm('¿Borrar contabilidad local? Exportá primero.')&&confirm('Confirmá borrado definitivo.')){await commit(E.empty(),{clearBackup:true});tab='Inicio';render()}}
async function loadDemo() {
    if(s.accounts.length&&!confirm('¿Cargar la demostración y conservar una copia local de la contabilidad actual?'))return;
    const startRevision=revision;
    const assets=await Promise.all(['demo.json','wallet-demo.json'].map(async file=>{
        const response=await fetch(file);
        if(!response.ok)throw Error('Demostración no disponible');
        return response.json();
    }));
    if(revision!==startRevision)return;
    const [base,wallet]=assets;
    const next={...base,accounts:wallet.accounts,cards:wallet.cards};
    const profiles=wallet.debitCards.map(profile=>debitProfile(null,profile,next.accounts));
    await promo.addDemoDebitProfiles(profiles,guard=>commit(next,{backup:true,guard}));
    render();
}

function download(txt,name,type){let a=document.createElement('a'),url=URL.createObjectURL(new Blob([txt],{type}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
document.addEventListener('click', event => {
    const button = event.target.closest('[data-act]');
    if (button && !submitting) act(button.dataset.act, button.dataset.id).catch(error => alert(error.message));
});
$('close').onclick = () => $('modal').close();
$('modal').addEventListener('cancel', event => {
    if (submitting) event.preventDefault();
});
$('form').onsubmit = async event => {
    event.preventDefault();
    if (submitting) return;
    submitting = $('submit').disabled = $('close').disabled = true;
    try {
        $('feedback').textContent = '';
        if (await modalAction(Object.fromEntries(new FormData(event.target))) !== false) $('modal').close();
    } catch (error) {
        $('feedback').textContent = error.message;
        $('feedback').scrollIntoView({block:'nearest'});
    } finally {
        submitting = $('submit').disabled = $('close').disabled = false;
    }
};
async function changePreference(patch) {
    if (!s || submitting) return;
    try { await commit({...s,settings:{...s.settings,...patch}}); }
    catch (error) { alert(error.message); }
}
$('theme').onclick = () => {
    const dark = !document.body.classList.contains('dark');
    return changePreference({darkMode:dark,theme:dark?'dark':'light'});
};
$('privacy').onclick = () => changePreference({hideAmounts:!s?.settings.hideAmounts});
systemTheme.addEventListener('change',()=>{if(s?.settings.theme==='system')render();});
$('import').onchange=async e=>{try{let f=e.target.files[0];if(!f)return;let data=Plan.migrate(JSON.parse(await f.text()));if(JSON.stringify(s)===JSON.stringify(data)){alert('Este respaldo ya está cargado.');return}if(!confirm('Vista previa: '+data.accounts.length+' cuentas, '+data.transactions.length+' movimientos y '+data.cards.length+' tarjetas. Corte '+data.metadata.cutoffDate+'. Se guardará una copia local anterior. ¿Importar?'))return;tab='Inicio';await commit(E.importState(s,data),{backup:true})}catch(x){alert('No se importó: '+x.message)}finally{e.target.value=''}};
const planContext={state:()=>s,day:()=>d,open,btn,fld,select,row,card,M,esc,commit,render,download};
const planner=planningUI(planContext),reports=reportUI(planContext);
const workspace=createWorkspaceUI({memberCalendar:(first,last)=>promo.memberCalendar(first,last),state:()=>s,day:()=>d,esc,M,btn,row,card,fld,select,open,commit,render,getOb,go,pendingIncome,
    debitLinked:id=>promo.instruments().filter(c=>c.method==='debit'&&c.accountId===id),
    debitGuard:()=>promo.revisionGuard()});
const promo=createPromoUI({state:()=>s,day:()=>d,esc,M,btn,row,card,fld,select,open,snapshot,save,download,render,commit,editDebit:()=>openDebitEditor(null,true)});
$('promo-import-file').onchange=async e=>{try{if(e.target.files[0])await promo.importFile(e.target.files[0])}catch(x){alert('No se importó: '+x.message)}finally{e.target.value=''}};
let installPrompt;
window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    $('install').hidden = false;
});
window.addEventListener('appinstalled', () => {
    installPrompt = null;
    $('install').hidden = true;
});
$('install').onclick = async () => {
    if (!installPrompt) return;
    const prompt = installPrompt;
    installPrompt = null;
    $('install').hidden = true;
    try { await prompt.prompt(); } catch (error) { $('offline-status').textContent = error.message; }
};
try {
    const stored = await snapshot('current');
    revision = stored.revision;
    s = Plan.migrate(stored.value ?? E.empty());
    if(stored.value&&JSON.stringify(stored.value)!==JSON.stringify(s))revision=await save(s,'current',revision,{backup:true});
    await promo.init();
    render();
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('./service-worker.js', {updateViaCache:'none'}).catch(() => {
            $('offline-status').textContent = 'Modo sin conexión no disponible. Volvé a cargar con internet.';
        });
    }
} catch(error) {
    $('app').textContent = 'No se pudo abrir el almacenamiento local: ' + error.message;
}

const refreshDate=()=>{if(s&&date()!==d)render();};
setInterval(refreshDate,15000);
window.addEventListener('focus',refreshDate);
document.addEventListener('visibilitychange',refreshDate);
