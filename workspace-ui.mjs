import {milestoneProgress} from './planning.mjs';
import * as E from './engine.mjs';
import * as F from './finance.mjs';
import {colors, displayDates as D, icon, iconNames, labelStatus as status} from './ui.mjs';

import {accountTemplate, accountTemplateChoice, accountTemplates, accountsForPanel, accountFace, readCardArt} from './wallet.mjs';

const filters = [['all','Todas'],['today','Hoy'],['week','7 días'],['fortnight','15 días'],
    ['month','Este mes'],['late','Vencidas'],['paid','Pagadas']];
const goalStates = ['pending','progress','completed','paused','archived'];
const taskStates = ['open','resolved','archived'];
const subStates = ['active','paused','cancelled','archived'];
const asOptions = values => values.map(value=>[value,status(value)]);
const empty = text => `<p class="muted">${text}</p>`;

export function createWorkspaceUI(ctx) {
    const {state,day,esc,M,btn,row,card,fld,select,open,commit,render,getOb,go} = ctx;
    const amountInput = (name,label,value='',required=false) =>
        fld(name,label,'number',value ?? '',`min="0" step="1" inputmode="numeric" ${required?'required':''}`);
    const dateInput = (name,label,value) => fld(name,label,'date',value ?? '');
    const opt = (name,label,items,value) => select(name,label,items,value ?? '');
    const accountOptions = () => [['','Sin cuenta'],...F.orderedAccounts(state().accounts).map(a=>[a.id,F.accountLabel(a)])];
    const cardOptions = () => [['','Sin tarjeta'],...state().cards.map(c=>[c.id,c.name])];
    const note = (name,label,value) => fld(name,label,'text',value || '');
    const update = async (callback, options) => {
        const next = structuredClone(state());
        callback(next);
        await commit(next,options);
        return true;
    };
    let accountId, accountFilter = {}, obligationFilter = 'all', obligationId;
    let calendarMonth, calendarMode = 'month';

    function accountCard(account, clickable, compact=false) {
        const position = F.accountPosition(state(),account,day());
        return accountFace(account,{
            esc,M,clickable,compact,name:F.accountLabel(account),amount:position.real,
            label:Object.hasOwn(F.accountTypes,account.type)?F.accountTypes[account.type]:'Tipo sin definir',
            reconciliation:account.archived?'Archivada':position.reconciled?'Conciliada hoy':'Por conciliar',
            updated:D(position.updated)
        });
    }

    function accountTiles(accounts, showActions=false, compact=false) {
        return `<div class="account-grid${compact?' home-account-grid':''}">${accounts.map(a=>showActions
            ? `<article class="account-panel-item">${accountCard(a,true)}
                <div class="actions account-panel-actions">${btn('Editar','account-edit',a.id)}
                    ${a.archived?'':btn('Conciliar','account-reconcile',a.id)}</div></article>`
            : accountCard(a,true,compact)).join('')}</div>`;
    }

    let editInputs;
    function dialogInputs(){
        editInputs?.abort();
        editInputs=new AbortController();
        return editInputs.signal;
    }

    function transactionRow(t, id) {
        const income = t.type === 'income' || t.type === 'transfer' && t.toAccountId === id;
        const route=t.type==='transfer'?[t.accountId,t.toAccountId].map(id=>{
            const account=state().accounts.find(a=>a.id===id);
            return account?F.accountLabel(account):'Cuenta por verificar';
        }).join(' ⇄ '):'';
        const detail = [D(t.date), t.historical?'Histórico':t.voided?'Anulado':t.reconciliationOnly||t.verificationStatus==='inferred_not_confirmed'?'Ruta por verificar':t.adjustment?'Conciliación':
            t.type==='transfer'?'Transferencia':t.cardAction==='payment'?'Pago de tarjeta':t.category,route].filter(Boolean).join(' · ');
        return row(t.description || t.name || 'Movimiento',(t.type==='transfer'&&!id?'⇄ ':income?'+':'−')+M(t.amount),detail)+(F.editable(t)?'<div class="actions tx-row-actions">'+btn('Editar movimiento','tx-edit',t.id)
            +(t.edits?.length&&!t.edits.at(-1).undoOf?btn('Deshacer corrección','tx-revert',t.id):'')+'</div>':'')+(t.type==='transfer'&&!t.voided&&(t.reconciliationOnly||t.verificationStatus==='inferred_not_confirmed')?btn('Verificar ruta','plan-route',t.id):'');
    }

    function accountsView() {
        const s = state();
        const a = s.accounts.find(a=>a.id===accountId);
        if (!a) {
            const ordered=accountsForPanel(s.accounts);
            const active=ordered.filter(a=>!a.archived);
            const archived=ordered.filter(a=>a.archived);
            return card('Mis cuentas',`<div class="accounts-summary">
                <div><small>Saldo consolidado real</small><strong class="num">${M(E.balance(s))}</strong></div>
                ${btn('Nueva cuenta','account-edit','','primary')}</div>`
                +(active.length?accountTiles(active,true):empty('Sin cuentas activas.'))
                +(archived.length?`<details><summary>Cuentas archivadas</summary>${accountTiles(archived,true)}</details>`:''));
        }
        const totals = F.accountTotals(s,a.id,day().slice(0,7));
        const history = F.accountMovements(s,a.id);
        const matches = history.filter(t => (!accountFilter.from || t.date>=accountFilter.from)
            && (!accountFilter.through || t.date<=accountFilter.through)
            && (!accountFilter.type || accountFilter.type===(t.adjustment?'adjustment':t.type)));
        const last = a.reconciliation;
        const title=F.accountLabel(a);
        const linked=ctx.debitLinked(a.id);
        const incoming=ctx.pendingIncome().filter(i=>i.accountId===a.id);
        return card(title,btn('Todas las cuentas','account-list')+accountCard(a,false)
            +(title!==a.name?row('Nombre de la cuenta',a.name):'')
            +row('Saldo calculado',M(E.accountBalance(s,a.id)),F.accountTypes[a.type] || 'Tipo sin definir')
            +(last?row('Último saldo informado',M(last.reported),D(last.date))
                +row('Diferencia registrada al conciliar',M(last.difference),last.note)
                +row('Diferencia al cotejar esa fecha hoy',M(last.reported-E.accountBalance(s,a.id,last.date))):empty('Conciliación pendiente.'))
            +`<div class="actions account-actions${accountTemplate(a)==='comecipar'?' account-blue-actions':''}">${a.archived?'':btn('Ingreso','income',a.id,'primary')+btn('Gasto','expense',a.id)+btn('Transferir','transfer',a.id)}
              ${btn('Conciliar','account-reconcile',a.id)}${btn('Editar','account-edit',a.id)}</div>`)
            +card('Actividad del mes',row('Ingresos',M(totals.income))+row('Egresos',M(totals.expense))
                +row('Transferencias recibidas',M(totals.received))+row('Transferencias enviadas',M(totals.sent))
                +row('Ajustes',M(totals.adjustment)))
            +card('Tarjetas de débito vinculadas',linked.length?linked.map(c=>
                `<div class="account-linked">${icon('card')}${btn(c.name,'debit-detail',c.id)}</div>`).join(''):
                empty('Sin tarjetas de débito vinculadas.'))
            +card('Reservas de la cuenta',s.reserves.filter(r=>!r.released&&r.accountId===a.id).map(r=>row(r.name||'Reserva',M(E.effectiveReserve(s,r)),r.date)).join('')||empty('Sin reservas asignadas.'))
            +card('Ingresos previstos asociados',incoming.length?incoming.map(i=>row(i.name,M(i.remaining),i.date||'Sin fecha prevista')
                +btn('Confirmar cobro','receive',i.id)).join(''):empty('Sin cobros pendientes asociados.'))
            +card('Movimientos',btn('Filtros','account-filter',a.id)
                + matches.slice(0,5).map(t=>transactionRow(t,a.id)).join('')
                +(matches.length>5?`<details><summary>Ver historial completo (${matches.length})</summary>${matches.slice(5).map(t=>transactionRow(t,a.id)).join('')}</details>`:'')
                +(!matches.length?empty('Sin movimientos en este periodo.'):''));
    }

    function obligationRows() {
        const s = state(), today = day(), through = E.addDays(today,366);
        const open = E.obligations(s,through);
        for (const o of s.obligations) {
            if (!open.some(x=>x.id===o.id)) {
                const refinanced = s.loans.some(l=>l.status==='refinanced'&&(l.id===o.loanId||l.id===o.sourceId));
                const historicalMinimum = o.minimumOf&&s.cards.some(c=>c.id===o.minimumOf);
                if(!historicalMinimum || o.status==='paid' || E.paid(s,o.id)) {
                    open.push({...o,remaining:E.left(s,o),status:refinanced?'archived':o.status});
                }
            }
        }
        const ids = new Set(open.map(o=>o.id));
        for (const t of s.transactions) {
            if (!t.obligationId || t.voided || ids.has(t.obligationId) || !E.paid(s,t.obligationId)) continue;
            ids.add(t.obligationId);
            open.push({id:t.obligationId,name:t.description || 'Obligación pagada',amount:E.paid(s,t.obligationId),
                status:'paid',remaining:0,lastPayment:t.date});
        }
        const order={'Vencida':0,'Pendiente':1,'Pagada':2,'Archivado':3,'Cancelado':3};
        return open.sort((a,b)=>(order[obligationStatus(a)]??3)-(order[obligationStatus(b)]??3)
            || (a.dueDate||'9999').localeCompare(b.dueDate||'9999'));
    }
    function obligationStatus(o) {
        if (['archived','cancelled'].includes(o.status)) return status(o.status);
        if (!o.remaining || o.status==='paid') return 'Pagada';
        return o.dueDate && o.dueDate<day() ? 'Vencida' : 'Pendiente';
    }
    function obligationCard(o, detail=false) {
        const state = obligationStatus(o);
        const active = state==='Pendiente' || state==='Vencida';
        const editable = active && o.kind!=='card_cycle';
        const actions = [
            active?btn(o.automatic?'Confirmar débito':'Registrar pago','pay',o.id,'primary'):'',
            editable?btn('Reservar','reserve',o.id):'',
            detail?'':btn(editable?'Editar / posponer':'Detalle','ob-detail',o.id)
        ].filter(Boolean);
        return `<article class="entry obligation-item">
            <div class="obligation-heading">
                <span class="tile-icon">${icon(o.automatic?'transfer':o.kind==='card_cycle'?'card':'calendar')}</span>
                <div class="obligation-copy">
                    <h3>${esc(o.name)}</h3>
                    <span class="obligation-date">${o.dueDateEstimated?'Vence (estimado)':'Vence'} <b>${esc(D(o.dueDate)||'A confirmar')}</b></span>
                </div>
                <div class="obligation-amount"><small>${active?'Por pagar':'Importe'}</small><strong class="num">${M(active?o.remaining:o.amount)}</strong></div>
            </div>
            <div class="entry-meta">
                <span>${detail?state+' · ':''}${o.essential?'Esencial':status(o.priority||'medium')}</span>
                ${o.suggestedDate?`<span>Fecha sugerida <b>${esc(D(o.suggestedDate))}</b></span>`:''}
            </div>
            ${actions.length?`<div class="actions obligation-actions${actions.length===3?' obligation-actions-three':''}">${actions.join('')}</div>`:''}
        </article>`;
    }
    function obligationsView() {
        const d = day(), items = obligationRows().filter(o => {
            const label = obligationStatus(o);
            if (obligationFilter === 'all') return true;
            if (obligationFilter === 'paid') return label==='Pagada';
            if (obligationFilter === 'late') return label==='Vencida';
            if (label!=='Pendiente' || !o.dueDate) return false;
            if (obligationFilter==='month') return o.dueDate.startsWith(d.slice(0,7));
            const offset = {today:0,week:7,fortnight:15}[obligationFilter];
            return o.dueDate>=d && o.dueDate<=E.addDays(d,offset);
        });
        const detail = obligationRows().find(o=>o.id===obligationId);
        if (detail) {
            const cycle = detail.kind === 'card_cycle';
            const open = ['Pendiente','Vencida'].includes(obligationStatus(detail));
            const linked = state().transactions.filter(t=>t.obligationId===detail.id || t.parentObligationId===detail.id);
            return card('Detalle',btn('Todas las obligaciones','ob-list')
                + obligationCard(detail,true)+row('Importe de referencia',M(detail.amount))
                + (detail.automatic?row('Débito automático',D(detail.expectedDebitDate || detail.dueDate)||'Por confirmar'):'')
                +(open?`<div class="actions">${cycle?'':btn('Editar','ob-edit',detail.id)+btn('Planificar','ob-plan',detail.id)
                    +btn('Pago histórico','ob-historical',detail.id)+btn('Vincular gasto','ob-link',detail.id)+btn('Archivar','ob-archive',detail.id)}
                    ${btn('Pago parcial','pay',detail.id)}</div>`:'')
                + (linked.length?'<h3>Pagos vinculados</h3>'+linked.map(t=>transactionRow(t)).join(''):''));
        }
        const groups = new Map();
        for (const o of items) {
            const label = obligationStatus(o);
            const key = label;
            if (!groups.has(key)) groups.set(key,[]);
            groups.get(key).push(o);
        }
        return card('Obligaciones','<div class="actions">'+btn('Nueva obligación','obligation','','primary')+'</div>'
            +`<div class="chips" role="group" aria-label="Filtrar obligaciones">${filters.map(([id,label])=>btn(label,'ob-filter',id,id===obligationFilter?'selected':'')).join('')}</div>`)
            +([...groups].map(([title,os])=>card(title,os.map(o=>obligationCard(o)).join(''))).join('')||empty('Sin obligaciones en este filtro.'));
    }

    function goalsView() {
        return card('Objetivos',btn('Nuevo objetivo','goal-edit','','primary')
            + state().goals.map(g => {
                const p = F.goalProgress(state(),g), milestones=milestoneProgress(state(),g);
                return `<article class="entry"><div class="entry-heading"><span class="tile-icon">${icon(g.icon||'goal')}</span>
                    <div><h3>${esc(g.name)}</h3><small>${status(p.status)}${g.targetDate?' · '+esc(D(g.targetDate)):''}</small></div>
                    <strong class="num">${p.amount===null?'Por definir':M(p.amount)}</strong></div>
                    <progress aria-label="Avance de ${esc(g.name)}" max="100" value="${p.percent}"></progress>
                    ${row('Pagado al comercio',M(milestones.paid))}${milestones.installmentPending||milestones.installmentPaid?
                        row('Capital financiado pendiente',M(milestones.capitalPending))+row('Cuotas efectivamente abonadas',M(milestones.installmentPaid))
                        +row('Saldo de cuotas',M(milestones.installmentPending)):''}${row('Reservado',M(milestones.reserved))}${row('Pendiente de pagar',milestones.toPay==null?'Por definir':M(milestones.toPay))}${row('Pendiente de financiar',milestones.toFund==null?'Por definir':M(milestones.toFund))}
                    ${(g.paymentPlan||[]).map(m=>row(m.name,m.amount==null?'Importe pendiente':M(m.amount),m.date||'Fecha por definir')+btn('Editar hito','plan-editmilestone',JSON.stringify([g.id,m.id]))+btn('Simular compra del hito','plan-finance',JSON.stringify([g.id,m.id]))).join('')}
                    ${btn('Simular compra del objetivo','plan-finance',JSON.stringify([g.id,null]))}${btn('Agregar hito','plan-milestone',g.id)}${g.paymentPlan?.length?btn('Pagar hito','plan-paygoal',g.id):''}
                    ${row('Acumulado',M(p.saved),p.percent+' %')}${row('Restante',p.remaining===null?'Por definir':M(p.remaining))}
                    <div class="actions">${!['completed','archived','paused'].includes(p.status)?btn('Reservar','reservegoal',g.id):''}
                    ${p.reserved?btn('Liberar','goal-release',g.id):''}${btn('Editar','goal-edit',g.id)}
                    ${!['completed','archived'].includes(p.status)?btn('Completar','goal-complete',g.id):''}</div></article>`;
            }).join(''));
    }

    function subscriptionsView() {
        const s = state(), costs = F.subscriptionTotals(s);
        return card('Suscripciones',row('Provisión mensual',M(costs.monthly))+row('Costo anual estimado',M(costs.annual))
            +btn('Nueva suscripción','sub-edit','','primary')+s.subscriptions.map(sub => {
                const charges = F.subscriptionCharges(s,sub.id);
                const last = charges[0];
                const account = s.accounts.find(a=>a.id===sub.accountId);
                const c = s.cards.find(c=>c.id===sub.cardId);
                return `<article class="entry"><div class="entry-heading"><span class="tile-icon">${icon('calendar')}</span>
                    <div><h3>${esc(sub.name)}</h3><small>${status(sub.status||'active')} · ${sub.frequency==='annual'?'Anual':'Mensual'}</small></div>
                    <strong class="num">${M(F.subscriptionCost(sub))}</strong></div>
                    ${row('Último cargo',last?M(last.amount):sub.lastChargeAmount!=null?M(sub.lastChargeAmount):'Sin cargo',last?D(last.date):'')}
                    ${row('Próxima renovación',D(F.nextSubscriptionRenewal(s,sub))||'Sin renovación prevista')}
                    ${row('Medio y último uso',c?.name||account?.name||'Por confirmar',D(sub.lastUsedDate)||'Sin uso informado')}
                    ${sub.taxAmount?row('IVA',M(sub.taxAmount)):''}${sub.extraAmount?row('Cargos adicionales',M(sub.extraAmount)):''}
                    <div class="actions">${btn('Cargo','sub-charge',sub.id)}${btn('Editar','sub-edit',sub.id)}${btn('La usé hoy','used',sub.id)}</div>
                    ${charges.length?`<details><summary>Historial de cargos</summary>${charges.map(t=>transactionRow(t)).join('')}</details>`:''}</article>`;
            }).join(''));
    }

    function calendarEntries(first,last){
        return [...F.scheduleEntries(state(),first,last),...ctx.memberCalendar(first,last)].sort((a,b)=>a.date.localeCompare(b.date));
    }
    const eventRow=item=>item.benefitId?row(item.label,item.detail,item.type)+btn('Ver beneficio','promo-detail',item.benefitId):row(item.label,item.amount==null?'Importe por definir':M(item.amount),item.type);
    function calendarView(projections) {
        const d = day();
        calendarMonth ||= d.slice(0,7);
        const first = E.monthDate(calendarMonth,1), last = E.monthDate(calendarMonth,31);
        const items = calendarEntries(first,last);
        const groups = new Map();
        for (const item of items) {
            if (!groups.has(item.date)) groups.set(item.date,[]);
            groups.get(item.date).push(item);
        }
        const entry = ([date,entries]) => card(D(date),entries.map(eventRow).join(''));
        const padding = (new Date(first+'T12:00:00Z').getUTCDay()+6)%7;
        const weekdays = ['L','M','X','J','V','S','D'];
        const grid = '<div class="month-grid">'+weekdays.map(w=>`<span class="weekday">${w}</span>`).join('')
            +'<span></span>'.repeat(padding)+Array.from({length:Number(last.slice(8))},(_,i)=>{
                const date = E.monthDate(calendarMonth,i+1);
                const count = groups.get(date)?.length;
                return count?btn(String(i+1),'calendar-day',date,date===d?'selected has-events':'has-events')
                    :`<span class="${date===d?'selected':''}">${i+1}</span>`;
            }).join('')+'</div>';
        const heading = new Intl.DateTimeFormat('es-PY',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(first+'T12:00:00Z'));
        return card('Calendario',`<div class="actions">${btn('Anterior','calendar-move',-1)}${btn('Siguiente','calendar-move',1)}</div>
            <div class="entry-heading"><h3>${esc(heading)}</h3></div><div class="chips">${btn('Mes','calendar-mode','month',calendarMode==='month'?'selected':'')}
            ${btn('Agenda','calendar-mode','agenda',calendarMode==='agenda'?'selected':'')}</div>`+(calendarMode==='month'?grid:''))
            +(calendarMode==='agenda'?[...groups].map(entry).join('')||empty('Sin eventos para este mes.'):
                empty('Tocá un día marcado para ver sus compromisos.'))
            +projections;
    }

    const pendingText = item => typeof item==='string'?item:item?.title||item?.name||item?.description||item?.item||'Pendiente';
    function monthlyChecks() {
        const labels = [['payment','Pagos y débitos'],['subscriptions','Renovaciones'],['statements','Extractos'],['balances','Saldos de cuentas']];
        const current = state().settings.monthlyChecklist?.[day().slice(0,7)] || {};
        return labels.map(([id,label])=>btn((current[id]?'✓ ':'')+label,'task-check',id,current[id]?'selected':'')).join('');
    }
    function pendingView() {
        return card('Datos pendientes',btn('Nuevo pendiente','task-edit','','primary')
            +(Array.isArray(state().pending)?state().pending:[]).map((item,i)=>
                `<article class="entry">${row(pendingText(item),status(item?.status||'open'),[status(item?.priority||'medium'),D(item?.reviewDate),item?.link?.label].filter(Boolean).join(' · '))}
                <div class="actions">${btn('Editar','task-edit',i)}${item?.status!=='resolved'?btn('Resolver','task-resolved',i):''}
                ${item?.status!=='archived'?btn('Archivar','task-archived',i):''}</div></article>`).join(''))
            +card('Revisión mensual','<div class="actions">'+monthlyChecks()+'</div>');
    }

    function visualSettings() {
        const s = state().settings;
        open('Apariencia',opt('theme','Modo',[['system','Automático'],['light','Claro'],['dark','Oscuro']],s.theme||(s.darkMode?'dark':'light'))
            +opt('textSize','Tamaño de texto',[['compact','Compacto'],['normal','Normal'],['large','Grande']],s.textSize||'normal')
            +opt('private','Ocultar importes',[['no','No'],['yes','Sí']],s.hideAmounts?'yes':'no')
            +opt('motion','Animaciones',[['yes','Activadas'],['no','Desactivadas']],s.reduceMotion?'no':'yes')
            +opt('detail','Vista de obligaciones',[['compact','Compacta'],['detail','Detallada']],s.obligationLayout||'detail'),
            f=>update(next=>Object.assign(next.settings,{
                theme:f.theme,darkMode:f.theme==='dark',textSize:f.textSize,hideAmounts:f.private==='yes',
                reduceMotion:f.motion==='no',obligationLayout:f.detail
            })));
    }

    async function action(a,id) {
        const s=state(), d=day();
        if (a==='accounts' || a==='account-list' || a==='account-detail') {
            accountId=a==='account-detail'?id:null; accountFilter={}; go('Cuentas'); return;
        }
        if (a==='account-edit') {
            const old=s.accounts.find(x=>x.id===id);
            const template=accountTemplateChoice(old?.template);
            const custom=old && (old.colorMode==='custom' || accountTemplate(old)==='generic') ? old.color : '';
            const infonet=old?.network!==null && [old?.network,old?.processor,old?.paymentNetwork].some(x=>String(x||'').toLowerCase().includes('infonet'));
            open(old?'Editar cuenta':'Nueva cuenta',fld('name','Nombre','text',old?.name||'','required maxlength="80"')
                +fld('alias','Alias (opcional)','text',old?.alias||'','maxlength="60"')
                +fld('bank','Banco (opcional)','text',old?.bank||'','maxlength="60"')
                +opt('type','Tipo de cuenta',Object.entries(F.accountTypes),old?.type||'bank')
                +opt('template','Plantilla de cuenta',Object.entries(accountTemplates),template)
                +opt('color','Color principal',[['','Color de plantilla'],...Object.entries(colors)],custom||'')
                +opt('icon','Icono',[['','Según plantilla'],...Object.entries(iconNames)],old?.icon||'')
                +amountInput('order','Orden de presentación (menor primero)',old?.displayOrder)
                +opt('favorite','Favorita',[['no','No'],['yes','Sí']],old?.favorite?'yes':'no')
                +opt('home','Mostrar en Inicio',[['yes','Sí'],['no','No']],old?.showOnHome===false?'no':'yes')
                +`<details class="payment-details"><summary>Ilustración personal</summary>
                    <p>Elegí un fondo decorativo JPG, PNG o WebP. Se guarda en el dispositivo y en el respaldo financiero privado.</p>
                    <label for="f-artwork">Imagen del dispositivo</label>
                    <input id="f-artwork" name="artwork" type="file" accept="image/jpeg,image/png,image/webp">
                    ${old?.artwork?'<label><input name="removeArtwork" type="checkbox"> Quitar la ilustración</label>':''}
                </details>`
                +opt('network','Red de la cuenta',[['','Sin indicar'],['infonet','Infonet']],infonet?'infonet':'')
                +(old?opt('archive','Estado de la cuenta',[['no','Activa'],['yes','Archivada']],old.archived?'yes':'no')
                    +row('Saldo de apertura',M(old.openingBalance))
                    :amountInput('balance','Saldo de apertura',0,true)),async f=>{
                const name=f.name.trim(), displayOrder=f.order===''?null:Number(f.order);
                if(!name || displayOrder!==null && !F.isAmount(displayOrder)) throw Error('Ingresá un nombre y un orden válido');
                const changingToCash=old && f.type==='cash' && old.type!=='cash';
                if(changingToCash && ctx.debitLinked(id).length) throw Error('Mové las tarjetas de débito a otra cuenta antes de cambiar el tipo a efectivo');
                const artwork=await readCardArt(f.artwork,old?.artwork,f.removeArtwork);
                return update(next=>{
                    const account=old?next.accounts.find(x=>x.id===id):{id:E.uid(),openingBalance:Number(f.balance)};
                    if (!old) next.accounts.push(account);
                    Object.assign(account,{name,alias:f.alias.trim()||null,bank:f.bank.trim()||null,type:f.type,template:f.template,
                        color:f.color||null,colorMode:f.color?'custom':'template',icon:f.icon||null,
                        displayOrder,favorite:f.favorite==='yes',showOnHome:f.home==='yes',artwork,
                        network:f.network||null,archived:f.archive==='yes',updatedAt:d});
                },changingToCash?{guard:ctx.debitGuard()}:undefined);
            });
        }
        if (a==='account-filter') open('Filtrar movimientos',dateInput('from','Desde',accountFilter.from)
            +dateInput('through','Hasta',accountFilter.through)
            +opt('type','Tipo',[['','Todos'],['income','Ingreso'],['expense','Gasto'],['transfer','Transferencia'],['adjustment','Ajuste']],accountFilter.type),
            async f=>{if(f.from&&f.through&&f.from>f.through)throw Error('El rango de fechas está invertido');accountFilter=f;render();return true;},'Aplicar');
        if (a==='account-reconcile') {
            open('Conciliar cuenta','<p>Si el saldo informado difiere, se registrará un ajuste con fecha y motivo.</p>'
                +amountInput('amount','Saldo confirmado',E.accountBalance(s,id),true)+dateInput('date','Fecha del saldo',d)+note('note','Observación')+note('reference','Comprobante opcional'),
                async f=>{const next=F.reconcile(state(),id,Number(f.amount),f.date,f.note,f.reference);
                    const delta=next.accounts.find(a=>a.id===id).reconciliation.difference;
                    if(delta&&!confirm('Se registrará un ajuste por '+M(delta)+'. ¿Confirmás?'))return false;
                    await commit(next); return true;});
        }
        if (a==='ob-filter') {obligationFilter=id;obligationId=null;render();return;}
        if (a==='ob-list'||a==='ob-detail') {obligationId=a==='ob-detail'?id:null;go('Obligaciones');return;}
        if (['ob-edit','ob-plan','ob-archive','ob-historical','ob-link'].includes(a)) {
            const o=getOb(id);
            if(!o || o.kind==='card_cycle') throw Error('La obligación no está disponible para esta operación');
            if (a==='ob-archive') {
                if(confirm('¿Archivar el pendiente y conservar sus pagos?')) await update(next=>saveOb(next,o,{status:'archived'}));
            }
            if (a==='ob-edit') {
                open('Editar este periodo',fld('name','Concepto','text',o.name,'required')+amountInput('amount','Importe',o.amount,true)
                    +dateInput('due','Vencimiento contractual confirmado',o.dueDate)+dateInput('debit','Fecha probable de débito',o.expectedDebitDate)
                    +opt('priority','Prioridad',asOptions(['high','medium','low']),o.priority||'medium')
                    +opt('essential','Esencial',[['yes','Sí'],['no','No']],o.essential?'yes':'no'),
                    f=>update(next=>{
                        if(Number(f.amount)<E.paid(next,o.id)) throw Error('Importe menor que los pagos vinculados');
                        saveOb(next,o,{name:f.name,amount:Number(f.amount),dueDate:f.due||null,dueDateEstimated:false,
                            expectedDebitDate:f.debit||null,priority:f.priority,essential:f.essential==='yes'});
                    }));
            }
            if (a==='ob-plan') {
                const incomes=E.incomes(s,E.addDays(d,1),E.addDays(d,366));
                const funding=E.cardFundingPlans(s,d).find(p=>p.id===id);
                open('Planificar pago',row('Vencimiento contractual',D(o.dueDate)||'Por confirmar')
                    +(funding?row('Cobertura prevista',M(funding.allocated),funding.source+' · '+funding.risk):'')
                    +opt('funding','Fuente prevista de pago',[['','Efectivo existente'],...incomes.map(i=>[i.id,i.name+' · '+D(i.date)])],o.fundingIncomeId)
                    +dateInput('date','Fecha sugerida de pago',o.suggestedDate||o.dueDate||d),
                    f=>{if(f.date&&o.dueDate&&f.date>o.dueDate&&!confirm('La fecha sugerida es posterior al vencimiento contractual. ¿Guardar el plan?'))return false;
                        return update(next=>saveOb(next,o,{suggestedDate:f.date||null,fundingIncomeId:f.funding||null}));});
            }
            if (a==='ob-historical') {
                open('Registrar pago histórico','<p>Usá este registro solo si el pago ya está reflejado en los saldos de apertura. Se reduce el pendiente sin tocar el saldo bancario.</p>'
                    +dateInput('date','Fecha real',s.metadata.cutoffDate)+amountInput('amount','Importe',o.remaining,true)
                    +opt('method','Medio',[['cash','Efectivo'],['debit','Débito'],['transfer','Transferencia'],['credit','Crédito'],['other','Otro']])
                    +opt('account','Cuenta',accountOptions())+opt('card','Tarjeta',cardOptions())+note('note','Observación')+note('reference','Comprobante opcional'),
                    async f=>{await commit(F.historicalPayment(state(),getOb(id),{date:f.date,amount:Number(f.amount),
                        paymentMethod:f.method,accountId:f.account||undefined,cardId:f.card||undefined,description:f.note||o.name}));return true;});
            }
            if (a==='ob-link') {
                const candidates=F.paymentCandidates(s,o);
                if (!candidates.length) throw Error('No hay gastos disponibles para vincular');
                open('Vincular gasto existente','<p>Revisá importe, fecha y concepto. El vínculo no registra otro débito.</p>'
                    +opt('tx','Movimiento',candidates.map(({transaction:t,score})=>[t.id,
                        `${score>=3?'Posible coincidencia · ':''}${D(t.date)} · ${M(t.amount)} · ${t.description||'Gasto'}`])),
                    async f=>{if(!confirm('¿Confirmás que ese gasto corresponde a esta obligación?'))return false;
                        await commit(F.editMovement(state(),f.tx,{obligationId:id}));return true;});
            }
        }
        if (a==='tx-edit') editTransaction(s.transactions.find(t=>t.id===id));
        if (a==='tx-revert') {
            const preview=F.undoMovementEdit(s,id);
            open('Deshacer última corrección',movementImpact(s,preview,id),async()=>{
                await commit(F.undoMovementEdit(state(),id));return true;
            },'Confirmar reversión');
        }
        if (a==='goal-edit') editGoal(s.goals.find(g=>g.id===id));
        if (a==='goal-complete') await update(next=>{next.goals.find(g=>g.id===id).status='completed';});
        if (a==='goal-release' && confirm('¿Liberar el importe reservado para este objetivo?')) {
            const g=s.goals.find(g=>g.id===id);
            await update(next=>next.reserves.filter(r=>r.targetId===(g.obligationId||g.id)).forEach(r=>{r.released=true;}));
        }
        if (a==='sub-edit') editSubscription(s.subscriptions.find(sub=>sub.id===id));
        if (a==='sub-charge') subscriptionCharge(s.subscriptions.find(sub=>sub.id===id));
        if (a==='calendar-move') {
            const [year,month]=calendarMonth.split('-').map(Number);
            calendarMonth=new Date(Date.UTC(year,month-1+Number(id),1)).toISOString().slice(0,7); render();
        }
        if (a==='calendar-mode') {calendarMode=id;render();}
        if (a==='calendar-day') open(D(id),calendarEntries(id,id).map(eventRow).join(''),async()=>true,'Cerrar');
        if (a==='appearance') visualSettings();
        if (a==='pending') go('Datos pendientes');
        if (a==='task-edit') editTask(id);
        if (a==='task-resolved'||a==='task-archived') await update(next=>writeTask(next,id,{status:a.slice(5)}));
        if (a==='task-check') await update(next=>{
            const checklist=next.settings.monthlyChecklist??={};
            const month=checklist[d.slice(0,7)]??={};
            month[id]=!month[id];
        });
        if (a==='loan-edit') editLoan(s.loans.find(l=>l.id===id));
        if (a==='loan-schedule') addInstallment(s.loans.find(l=>l.id===id));
    }

    function saveOb(book,o,patch) {
        const index=book.obligations.findIndex(x=>x.id===o.id);
        const {remaining,...original}=o;
        const changed={...original,...patch};
        if(index<0) book.obligations.push(changed);
        else book.obligations[index]=changed;
    }

    function movementImpact(before,after,id){
        const d=day(),old=E.overview(before,d),updated=E.overview(after,d);
        const affected=before.accounts.filter(a=>E.accountBalance(before,a.id)!==E.accountBalance(after,a.id));
        const from=before.transactions.find(t=>t.id===id),to=after.transactions.find(t=>t.id===id);
        const affectedBudgets=new Map([...E.budgetView(before,from.date),...E.budgetView(after,to.date)].filter(b=>[from.budgetId,to.budgetId].includes(b.id)).map(b=>[b.id,b]));
        const comparison=(name,a,b)=>row(name,M(b),'Anterior '+M(a)+' · variación '+M(b-a));
        const cardChanges=before.cards.filter(c=>E.cardLedger(before,c).debt!==E.cardLedger(after,c).debt);
        const changes=after.transactions.filter(t=>t.edits?.at(-1)?.correctionId===to.edits?.at(-1)?.correctionId&&to.edits?.at(-1)?.correctionId);
        return '<h3>Vista previa del impacto</h3>'
            +(changes.length>1?'<p>Se corregirán '+changes.length+' movimientos en el mismo lote.</p>':'')
            +comparison('Importe del movimiento',from.amount,to.amount)
            +comparison('Saldo consolidado',old.balance,updated.balance)+comparison('Disponible seguro',old.raw,updated.raw)
            +comparison('Compromisos protegidos',old.commitments,updated.commitments)
            +comparison('Presupuestos protegidos',old.budgetReserve,updated.budgetReserve)
            +comparison('Reservas adicionales y tarjetas',old.virtual+old.cardReserve,updated.virtual+updated.cardReserve)
            +comparison('Saldo proyectado a 30 días',E.forecast(before,d,30).at(-1).cash,E.forecast(after,d,30).at(-1).cash)
            +affected.map(a=>comparison(F.accountLabel(a),E.accountBalance(before,a.id),E.accountBalance(after,a.id))).join('')
            +[...affectedBudgets.values()].map(b=>comparison('Consumido en '+b.name,E.spent(before,b),E.spent(after,b))).join('')
            +cardChanges.map(c=>comparison('Deuda de '+c.name,E.cardLedger(before,c).debt,E.cardLedger(after,c).debt)).join('');
    }

    function editTransaction(t) {
        if (!F.editable(t)) throw Error('Este movimiento no admite edición');
        const s=state(),fields=new Set(F.editFields(t));
        const applicable=key=>fields.has(key);
        const budgetOptions=date=>{
            const budgets=E.budgetView(s,date);
            return [['','Sin presupuesto'],...budgets.map(b=>[b.id,b.name]),
                ...(t.budgetId&&!budgets.some(b=>b.id===t.budgetId)?[[t.budgetId,'Presupuesto de origen']]:[])];
        };
        const categories=[['','Sin categoría'],...[...new Set([...s.categories,t.category].filter(Boolean))].map(x=>[x,x])];
        const obs=E.obligations(s,E.addDays(day(),366)).filter(o=>!o.cardId&&o.kind!=='card_cycle'&&!o.subscriptionId);
        const obligationOptions=[['','Sin vínculo'],...obs.map(o=>[o.id,o.name])];
        if(t.obligationId&&!obs.some(o=>o.id===t.obligationId)) obligationOptions.push([t.obligationId,'Obligación vinculada']);
        const methods=new Map([['','Sin indicar'],['debit','Débito'],['cash','Efectivo'],['transfer','Transferencia']]);
        if(t.paymentMethod&&!methods.has(t.paymentMethod)) methods.set(t.paymentMethod,'Medio original');
        const linked=t.promotionId||t.promoAction||t.cardAction||t.debitCardId||t.obligationId||t.subscriptionId||t.salaryBatchId||t.settlementBatchId||t.goalPurchaseId;
        let preview,source;
        open('Editar movimiento',note('description','Descripción',t.description)
            +opt('category','Categoría',categories,t.category)+opt('budget','Presupuesto',budgetOptions(t.date),t.budgetId)
            +(linked?'<p>Corrección vinculada. Los campos disponibles preservan el instrumento y sus referencias. Revisá el efecto antes de confirmar.</p>':'')
            +(applicable('amount')?amountInput('amount','Importe',t.amount,true):row('Importe registrado',M(t.amount)))
            +(applicable('date')?dateInput('date','Fecha efectiva',t.date):row('Fecha registrada',D(t.date)))
            +(applicable('paymentMethod')?opt('method','Medio de pago',[...methods],t.paymentMethod):'')
            +(applicable('accountId')?opt('account','Cuenta de origen o registro',accountOptions(),t.accountId):'')
            +(applicable('toAccountId')?opt('to','Cuenta de destino',accountOptions(),t.toAccountId):'')
            +(applicable('obligationId')?opt('ob','Obligación vinculada',obligationOptions,t.obligationId):'')
            +'<div id="tx-impact" aria-live="polite"></div>'
            +((t.edits||[]).length?'<details><summary>Historial de correcciones</summary>'+[...t.edits].reverse().map(e=>
                row(e.before.description||'Movimiento',M(e.before.amount),[D(e.before.date),D(e.at.slice(0,10)),e.undoOf?'Reversión':'Corrección'].join(' · '))).join('')+'</details>':''),
            async f=>{
                const patch={description:f.description,category:f.category||null,budgetId:f.budget||null};
                for(const [key,field] of [['amount','amount'],['date','date'],['paymentMethod','method'],['accountId','account'],['toAccountId','to'],['obligationId','ob']]){
                    if(applicable(key))patch[key]=key==='amount'?Number(f[field]):f[field]||null;
                }
                const signature=JSON.stringify(patch), current=state();
                if(preview===signature&&source===current){
                    await commit(F.editMovement(current,t.id,patch,{confirmLinks:true}));
                    return true;
                }
                const next=F.editMovement(current,t.id,patch,{confirmLinks:true});
                if(next===current)throw Error('No hay cambios para guardar');
                document.getElementById('tx-impact').innerHTML=movementImpact(current,next,t.id);
                document.getElementById('tx-impact').scrollIntoView({block:'nearest'});
                document.getElementById('submit').textContent='Confirmar corrección';
                preview=signature;source=current;
                return false;
            },'Ver impacto');
        document.getElementById('form').addEventListener('input',event=>{
            if(!document.getElementById('tx-impact'))return;
            preview=null;
            document.getElementById('submit').textContent='Ver impacto';
            document.getElementById('tx-impact').textContent='';
            if(event.target.id==='f-date'&&event.target.value){
                const budget=document.getElementById('f-budget'), old=budget.value;
                const opts=budgetOptions(event.target.value);
                budget.replaceChildren(...opts.map(([id,label])=>new Option(label,id,false,id===old)));
            }
        },{signal:dialogInputs()});
    }

    function editGoal(old) {
        const book=state();
        const obligations=[['','Sin vínculo'],...book.obligations.map(o=>[o.id,o.name])];
        open(old?'Editar objetivo':'Nuevo objetivo',fld('name','Nombre','text',old?.name||'','required')
            + amountInput('amount','Importe objetivo',old?.amount)+dateInput('date','Fecha objetivo',old?.targetDate)
            + amountInput('ideal','Importe ideal',old?.idealAmount)+amountInput('max','Máximo',old?.maxAmount)
            +opt('private','Visibilidad',[['no','Compartible'],['yes','Privado']],old?.private?'yes':'no')
            + opt('icon','Icono',Object.entries(iconNames),old?.icon||'goal')
            + opt('status','Estado',asOptions(goalStates),old?.status||'pending')
            + opt('ob','Obligación asociada',obligations,old?.obligationId),f=>update(next=>{
            const goal=old?next.goals.find(g=>g.id===old.id):{id:E.uid()};
            if(!old)next.goals.push(goal);
            Object.assign(goal,{name:f.name,amount:f.amount===''?null:Number(f.amount),targetDate:f.date||null,
                idealAmount:f.ideal===''?null:+f.ideal,maxAmount:f.max===''?null:+f.max,private:f.private==='yes',icon:f.icon,status:f.status,obligationId:f.ob||null});
        }));
    }

    function editSubscription(old) {
        const sub=old||{};
        open(old?'Editar suscripción':'Nueva suscripción',fld('name','Nombre','text',sub.name||'','required')
            +amountInput('amount','Importe habitual',sub.amount??sub.realMonthlyAmount,true)
            +amountInput('tax','IVA',sub.taxAmount)+amountInput('extra','Cargos adicionales',sub.extraAmount)
            +opt('frequency','Frecuencia',[['monthly','Mensual'],['annual','Anual']],sub.frequency||'monthly')
            +dateInput('next','Confirmar próxima renovación',sub.nextChargeDate)+dateInput('used','Último uso',sub.lastUsedDate)
            +opt('account','Cuenta de débito',accountOptions(),sub.accountId)+opt('card','Tarjeta de crédito',cardOptions(),sub.cardId)
            +opt('status','Estado',asOptions(subStates),subStates.includes(sub.status)?sub.status:'active')
            +opt('plan','Incluir renovaciones en compromisos',[['yes','Sí'],['no','No']],(sub.planRenewal??!old)?'yes':'no'),
            f=>update(next=>{
                if(f.account&&f.card) throw Error('Seleccioná un solo medio de pago');
                if(f.plan==='yes'&&!f.next) throw Error('Indicá la próxima renovación para planificarla');
                const changed=old?next.subscriptions.find(x=>x.id===old.id):{id:E.uid()};
                if(!old)next.subscriptions.push(changed);
                Object.assign(changed,{name:f.name,amount:Number(f.amount),taxAmount:Number(f.tax||0),extraAmount:Number(f.extra||0),
                    frequency:f.frequency,nextChargeDate:f.next||null,lastUsedDate:f.used||null,status:f.status,
                    accountId:f.account||null,cardId:f.card||null,planRenewal:f.plan==='yes'});
            }));
    }

    function subscriptionCharge(sub) {
        const d=day(), annual=sub.frequency==='annual';
        open('Registrar cargo',amountInput('amount','Importe real',F.subscriptionCost(sub),true)
            +dateInput('date','Fecha efectiva',d)+fld('period','Periodo de renovación',annual?'number':'month',
                (F.nextSubscriptionRenewal(state(),sub)||d).slice(0,annual?4:7),'required')
            +opt('account','Cuenta',accountOptions(),sub.accountId)+opt('card','Tarjeta de crédito',cardOptions(),sub.cardId)
            +opt('historical','Tipo de registro',[['no','Cargo real'],['yes','Histórico incluido en apertura']]),
            async f=>{
                if(f.account&&f.card)throw Error('Seleccioná un solo medio');
                await commit(F.chargeSubscription(state(),sub.id,{date:f.date,amount:Number(f.amount),accountId:f.account||undefined,
                    cardId:f.card||undefined,period:f.period,historical:f.historical==='yes'}));return true;
            });
    }

    function writeTask(next,id,patch) {
        if(!Array.isArray(next.pending)) throw Error('Revisá el formato de pendientes del respaldo');
        const item=next.pending[id];
        const value={...(typeof item==='string'?{title:item}:item),...patch};
        value.id ||= E.uid();
        if(id==='')next.pending.push(value);
        else next.pending[id]=value;
    }

    function editTask(id) {
        const s=state(), item=s.pending?.[id];
        const targets=[['','Sin vínculo']];
        for(const group of ['accounts','cards','loans','obligations']){
            for(const entry of s[group]) targets.push([JSON.stringify([group,entry.id]),entry.name||entry.id]);
        }
        open(item?'Editar pendiente':'Nuevo pendiente',fld('title','Tarea','text',item?pendingText(item):'','required')
            +opt('priority','Prioridad',asOptions(['high','medium','low']),item?.priority||'medium')
            +dateInput('date','Fecha de revisión',item?.reviewDate)
            +opt('status','Estado',asOptions(taskStates),item?.status||'open')
            +opt('link','Vínculo',targets,item?.link?JSON.stringify([item.link.group,item.link.id]):''),
            f=>update(next=>{
                const [group,key]=f.link?JSON.parse(f.link):[];
                writeTask(next,id,{title:f.title,priority:f.priority,reviewDate:f.date||null,status:f.status,
                    link:group?{group,id:key,label:next[group].find(x=>x.id===key)?.name}:null});
            }));
    }

    function editLoan(loan) {
        if (!loan) throw Error('Préstamo inexistente');
        open('Actualizar préstamo',row('Estado',status(loan.status||'active'))
            +amountInput('principal','Capital pendiente informado',loan.outstandingPrincipal)
            +amountInput('payment','Cuota habitual',loan.monthlyPayment??loan.installmentAmount)
            +fld('rate','Tasa anual nominal (%)','number',loan.rateTan??'','step="any" min="0"')
            +amountInput('fees','Cargos mensuales conocidos',loan.monthlyFees)
            +opt('collection','Forma de cobro',[['regular','Pago por cuenta'],['salary_withheld_at_credit','Retención al acreditar salario']],loan.collectionMode)
            +opt('source','Fuente salarial',[['','Por institución o sin definir'],...state().incomes.fixed.map(i=>[i.id,i.name])],loan.salarySourceId)
            +note('institution','Institución para retenciones de grupo',loan.salaryIncomeInstitution)
            +opt('occurrence','Ocurrencia salarial exacta',[['','Sin seleccionar'],...E.incomes(state(),day(),E.addDays(day(),90)).filter(i=>i.sourceId).map(i=>[i.canonicalId||i.id,i.name+' · '+D(i.date)])],loan.salaryOccurrenceId)
            +note('note','Nota de actualización',loan.principalNote)
            +`<details><summary>Cronograma registrado</summary>${(Array.isArray(loan.paymentSchedule)?loan.paymentSchedule:[]).map(x=>
                row(D(x.dueDate||x.date)||'Fecha por confirmar',M(x.amount??x.installmentAmount??0),
                    [x.dueDateEstimated?'Fecha estimada':'',x.principal!=null?'Capital '+M(x.principal):'',
                        x.interest!=null?'Intereses '+M(x.interest):'',x.tax!=null?'IVA '+M(x.tax):'',
                        x.expectedDebitDate?'Débito previsto '+D(x.expectedDebitDate):'',
                        x.status?status(x.status):''].filter(Boolean).join(' · '))).join('')}</details>`,
            f=>update(next=>{
                const target=next.loans.find(l=>l.id===loan.id);
                target.principalHistory=[...(target.principalHistory||[]),{date:day(),previous:target.outstandingPrincipal??null}];
                Object.assign(target,{outstandingPrincipal:f.principal===''?null:Number(f.principal),principalNote:f.note,monthlyPayment:f.payment===''?null:+f.payment,rateTan:f.rate===''?null:+f.rate,monthlyFees:f.fees===''?null:+f.fees,collectionMode:f.collection,salarySourceId:f.source||null,salaryIncomeInstitution:f.institution.trim()||null,salaryOccurrenceId:f.occurrence||null});
            }));
    }

    function addInstallment(loan) {
        if (!loan || loan.status==='refinanced') throw Error('Préstamo sin cuotas nuevas');
        open('Añadir cuota',dateInput('date','Fecha de vencimiento',day())
            +opt('estimated','Origen de la fecha',[['no','Contractual'],['yes','Estimada']])
            +amountInput('amount','Importe total de la cuota','',true)+amountInput('principal','Capital')
            +amountInput('interest','Intereses')+amountInput('tax','IVA')
            +dateInput('debit','Fecha probable de débito')
            +opt('auto','¿Débito automático?',[['no','No'],['yes','Sí']]),async f=>{
            const optional=key=>f[key]===''?null:Number(f[key]);
            await commit(F.addLoanInstallment(state(),loan.id,{date:f.date,amount:Number(f.amount),
                principal:optional('principal'),interest:optional('interest'),tax:optional('tax'),
                expectedDebitDate:f.debit||null,dueDateEstimated:f.estimated==='yes',automatic:f.auto==='yes'}));
            return true;
        });
    }

    return {action,accountTiles,accountsView,obligationsView,goalsView,subscriptionsView,calendarView,pendingView,transactionRow};
}
