import * as C from './cards.mjs';
export {cardLedger,cardMetrics,cycle,purchaseWarnings,promotionQuote,minimumStatus,statementRemaining,alerts as cardAlerts} from './cards.mjs';
export const money=n=>new Intl.NumberFormat('es-PY',{maximumFractionDigits:0}).format(n)+' ₲';
export const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const addDays=(d,n)=>{let x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
export const monthDate=(m,day)=>{let [y,k]=m.split('-').map(Number);return m+'-'+String(Math.min(day,new Date(Date.UTC(y,k,0)).getUTCDate())).padStart(2,'0')};
export const nextMonth=m=>addDays(monthDate(m,31),1).slice(0,7);
export const uid=()=>crypto.randomUUID();
export function empty(){return {schemaVersion:2,metadata:{id:uid(),cutoffDate:today(),currency:'PYG',timezone:'America/Asuncion'},settings:{darkMode:false,safetyBuffer:0},accounts:[],incomes:{fixed:[],scheduled:[],salaryChanges:[],variableRecurring:{}},recurringExpenses:[],loans:[],cards:[],promotions:[],obligations:[],subscriptions:[],budgets:[],goals:[],reserves:[],transactions:[],categories:['Alimentación','Transporte','Otros'],projection:{},pending:[]}}
const int=x=>Number.isSafeInteger(x)&&x>=0;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && addDays(value, 0) === value;
const validMonth = value => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const validId = value => typeof value === 'string' && value.trim().length > 0;

export function validate(s) {
    const cutoff = s?.metadata?.cutoffDate;
    if (s?.schemaVersion !== 2 || !validDate(cutoff) || cutoff < '2000-01-01' || cutoff > '2100-12-31') {
        throw Error('Se requiere respaldo V2 con fecha de corte válida');
    }
    if (s.metadata.currency != null && s.metadata.currency !== 'PYG') throw Error('La moneda debe ser PYG');
    if (!isRecord(s.settings) || !int(s.settings.safetyBuffer ?? 0)) throw Error('Configuración inválida');
    for (const key of ['accounts', 'obligations', 'transactions', 'reserves', 'budgets', 'loans', 'cards',
        'goals', 'recurringExpenses', 'subscriptions']) {
        if (!Array.isArray(s[key])) throw Error('Falta ' + key);
        const ids = new Set();
        for (const row of s[key]) {
            if (!isRecord(row) || !validId(row.id) || ids.has(row.id)) throw Error('ID inválido o duplicado en ' + key);
            ids.add(row.id);
            if (row.amount != null && !int(row.amount)) throw Error('Importe inválido en ' + key);
        }
    }
    if (!Array.isArray(s.categories) || s.categories.some(c => !validId(c))) throw Error('Categorías inválidas');
    if (!isRecord(s.incomes) || ['scheduled', 'fixed'].some(key => !Array.isArray(s.incomes[key]))) {
        throw Error('Ingresos inválidos');
    }
    if (s.incomes.salaryChanges != null && !Array.isArray(s.incomes.salaryChanges)) throw Error('Cambios de sueldo inválidos');
    for (const income of s.incomes.scheduled) {
        if (!isRecord(income) || !validId(income.id) || !int(income.amount)
            || (income.date != null && !validDate(income.date))) throw Error('Ingreso previsto inválido');
    }
    for (const expense of s.recurringExpenses) {
        if ((expense.startMonth != null && !validMonth(expense.startMonth))
            || (expense.endMonth != null && !validMonth(expense.endMonth))) throw Error('Periodo recurrente inválido');
    }
    for (const obligation of s.obligations) {
        if (obligation.dueDate != null && !validDate(obligation.dueDate)) throw Error('Vencimiento inválido');
        const plan = obligation.repaymentPlan;
        if (plan != null && (!validMonth(plan.startMonth) || !int(plan.monthlyAmount) || !plan.monthlyAmount
            || !Number.isInteger(plan.day) || plan.day < 1 || plan.day > 31)) throw Error('Plan de pagos inválido');
    }
    const targets = new Set();
    for (const reserve of s.reserves) {
        if (!validId(reserve.targetId) || !int(reserve.amount) || !int(reserve.paidAtCreation ?? 0)
            || (!reserve.released && targets.has(reserve.targetId))) throw Error('Reserva inválida o duplicada');
        if (!reserve.released) targets.add(reserve.targetId);
    }
    const accounts = new Set(s.accounts.map(account => account.id));
    if (s.accounts.some(account => !int(account.openingBalance))) throw Error('Saldo inicial inválido');
    for (const t of s.transactions) {
        if (!int(t.amount)) throw Error('Movimiento inválido');
        if (t.historical) continue;
        if (!validDate(t.date) || t.date < cutoff) throw Error('Fecha de movimiento inválida o anterior al corte');
        if (!['income', 'expense', 'transfer'].includes(t.type)) throw Error('Tipo de movimiento inválido');
        if (t.affectsBalance !== false && !accounts.has(t.accountId)) throw Error('Cuenta de movimiento no existe');
        if (t.type === 'transfer' && (!accounts.has(t.toAccountId) || t.toAccountId === t.accountId)) {
            throw Error('Cuenta destino inválida');
        }
    }
    return C.validateCards(s);
}
export const active=s=>s.transactions.filter(t=>!t.voided&&!t.historical&&t.affectsBalance!==false);
export function accountBalance(s,id,through){return (s.accounts.find(a=>a.id===id)?.openingBalance||0)+active(s).filter(t=>!through||t.date<=through).reduce((v,t)=>v+(t.accountId===id?(t.type==='income'?t.amount:-t.amount):0)+(t.type==='transfer'&&t.toAccountId===id?t.amount:0),0)}
export const balance=s=>s.accounts.reduce((v,a)=>v+accountBalance(s,a.id),0);
export const paid=(s,id)=>s.transactions.filter(t=>!t.voided&&(t.historical?t.historicalSettlement===true:t.affectsBalance!==false)).filter(t=>(t.obligationId===id||t.parentObligationId===id)&&t.type==='expense').reduce((v,t)=>v+t.amount,0);
export const effectiveReserve=(s,r)=>Math.max(0,r.amount-Math.max(0,paid(s,r.targetId)-(r.paidAtCreation||0)));
export const reserved=(s,id)=>s.reserves.filter(r=>r.targetId===id&&!r.released).reduce((v,r)=>v+effectiveReserve(s,r),0);
export const left=(s,o)=>s.cards.some(c=>c.id===o.id)?C.cardLedger(s,s.cards.find(c=>c.id===o.id)).oldDebt:Math.max(0,o.amount-paid(s,o.id));
export const spent=(s,b)=> (b.spent||0)+s.transactions.filter(t=>!t.voided&&!t.historical&&(t.affectsBalance!==false||t.cardAction==='purchase')&&t.budgetId===b.id&&t.type==='expense'&&t.cardAction!=='payment').reduce((v,t)=>v+t.amount,0);
export const budgetLeft=(s,b)=>Math.max(0,b.amount-spent(s,b));
function subscriptionObligations(s, through, existing) {
    const renewals = [];
    for (const sub of s.subscriptions) {
        if (!sub.planRenewal || !sub.nextChargeDate || ['paused','cancelled','archived','inactive'].includes(sub.status)) continue;
        const annual = sub.frequency === 'annual';
        const first = sub.nextChargeDate.slice(0,7);
        for (let month = first; month <= through.slice(0,7); month = nextMonth(month)) {
            if (annual && month.slice(5) !== first.slice(5)) continue;
            const date = monthDate(month, Number(sub.nextChargeDate.slice(8)));
            if (date < s.metadata.cutoffDate || date > through) continue;
            const period = annual ? month.slice(0,4) : month;
            const id = `subscription:${sub.id}:${period}`;
            if (existing.has(id) || s.transactions.some(t => !t.voided && t.subscriptionId === sub.id && t.obligationId !== id
                && (t.subscriptionPeriod||t.date?.slice(0,annual?4:7)) === period)) continue;
            const amount = (sub.amount ?? sub.realMonthlyAmount ?? 0) + (sub.taxAmount ?? 0) + (sub.extraAmount ?? 0);
            renewals.push({id,name:sub.name,amount,dueDate:date,essential:true,kind:'subscription',
                status:'pending',subscriptionId:sub.id,subscriptionPeriod:period});
        }
    }
    return renewals;
}

export function obligations(s,through){const refinanced=new Set(s.loans.filter(l=>l.status==='refinanced').map(l=>l.id));const a=s.obligations.filter(o=>!['cancelled','paid','archived'].includes(o.status)&&!refinanced.has(o.sourceId)&&!refinanced.has(o.loanId));const ids=new Set(s.obligations.map(o=>o.id));for(let m=s.metadata.cutoffDate.slice(0,7);m<=through.slice(0,7);m=nextMonth(m)){for(const r of s.recurringExpenses){if(['cancelled','paused','archived'].includes(r.status)||m<r.startMonth||r.endMonth&&m>r.endMonth)continue;const id=r.id+':'+m;if(ids.has(id)||s.obligations.some(o=>o.sourceId===r.id&&(o.occurrenceMonth??o.dueDate?.slice(0,7))===m))continue; a.push({...r,id,sourceId:r.id,occurrenceMonth:m,dueDate:monthDate(m,r.day||14),dueDateEstimated:!r.day,status:'pending',essential:r.protected});ids.add(id)}}a.push(...subscriptionObligations(s,through,ids));for(const parent of a.filter(o=>o.repaymentPlan)){let plan=parent.repaymentPlan,remaining=left(s,parent);for(let m=plan.startMonth;m<=through.slice(0,7)&&remaining>0;m=nextMonth(m)){let date=monthDate(m,plan.day),id=parent.id+':'+m;let already=paid(s,id);
const override=s.obligations.find(o=>o.id===id);
if(override){
    if(!['cancelled','paid','archived'].includes(override.status))remaining-=Math.max(0,override.amount-already);
    continue;
}
let amount=Math.min(plan.monthlyAmount,remaining+already);if(amount>already){a.push({id,name:parent.name+' · entrega mensual',amount,dueDate:date,kind:'repayment',essential:true,priority:'high',status:'pending',sourceId:parent.id,parentObligationId:parent.id});remaining-=amount-already}}}return [...a.map(o=>({...o,remaining:o.minimumOf?Math.min(left(s,o),left(s,a.find(x=>x.id===o.minimumOf)||o)):left(s,o)})).map(o=>{let c=s.cards.find(c=>c.id===o.id);if(c)return {...o,remaining:C.cardLedger(s,c).oldDebt};if(o.minimumOf){let c=s.cards.find(c=>c.id===o.minimumOf);if(c){
    const statement=c.statements?.find(st=>st.dueDate===o.dueDate);
    const minimum=C.minimumStatus(s,c,statement);
    const remaining=minimum.amount==null
        ? o.dueDate<s.metadata.cutoffDate?0:Math.min(o.remaining,C.cardLedger(s,c).oldDebt)
        : Math.min(o.remaining,minimum.amount);
    return {...o,remaining,minimumUnverified:minimum.amount==null||minimum.reconcile};
}}return o}),...C.cardObligations(s)].filter(o=>o.remaining>0)}
export function incomes(s, d, through, {includePending = false} = {}) {
    const entries = s.incomes.scheduled.filter(i=>i.status!=='cancelled');
    const months = new Set(entries.map(i=>i.date?.slice(0,7)));
    for (let month=d.slice(0,7); month<=through.slice(0,7); month=nextMonth(month)) {
        if (months.has(month)) continue;
        for (const fixed of s.incomes.fixed) {
            const payouts = fixed.payouts || [];
            const confirmed = (s.incomes.salaryChanges??[]).filter(change=>change.status==='confirmed'
                && change.date?.slice(0,7)<=month && change.targetIncomeId===fixed.id).at(-1);
            for (const [index,payout] of payouts.entries()) {
                entries.push({id:`${fixed.id}:${month}:${index}`,name:fixed.name,
                    amount:payout.amount+(confirmed?.netDelta||0),date:monthDate(month,payout.day),
                    accountId:payout.accountId??fixed.accountId,confidence:'usual'});
            }
        }
        const variable = s.incomes.variableRecurring;
        if (variable?.floorEstimate) entries.push({id:'guards:'+month,name:'Guardias (estimación)',amount:variable.floorEstimate,
            date:monthDate(month,31),accountId:variable.accountId,confidence:'estimate'});
    }
    const received = new Map();
    for (const t of active(s)) {
        if (t.type==='income' && t.incomeId) received.set(t.incomeId,(received.get(t.incomeId)||0)+t.amount);
    }
    const destinations = s.incomes.accountTargets || {};
    return entries.map(i=>({...i,
        accountId:Object.hasOwn(destinations,i.id)?destinations[i.id]:i.accountId,
        remaining:Math.max(0,i.amount-(received.get(i.id)||0))}))
        .filter(i=>i.remaining && (includePending ? !i.date || i.date<=through : i.date>=d && i.date<=through))
        .sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));
}
export function budgetView(s,d,h){let m=d.slice(0,7),a=[],groups=new Map();for(const b of s.budgets){const key=b.seriesId||b.id;let list=groups.get(key)||[];list.push(b);groups.set(key,list)}for(const [key,list] of groups){let b=list.filter(x=>x.period<=m).sort((x,y)=>y.period.localeCompare(x.period))[0];if(!b)continue;if(b.period===m){let amount=b.amount;if(b.protectUntil&&d>b.protectUntil)amount=b.monthlyAmount??b.amount;a.push({...b,seriesId:key,amount})}else{a.push({...b,seriesId:key,id:key+':'+m,period:m,amount:b.monthlyAmount??b.amount,spent:0,protectUntil:monthDate(m,b.reserveDay||31)})}}return a}
export function overview(s,d=today()){d=d<s.metadata.cutoffDate?s.metadata.cutoffDate:d;let future=incomes(s,d,addDays(d,62)),next=future[0],nextLater=future.find(i=>i.date>d),h=nextLater?addDays(nextLater.date,-1):addDays(d,30);if(h<d)h=d;const obs=obligations(s,h);let essentials=obs.filter(o=>o.essential&&o.dueDate&&o.dueDate<=h);const bs=budgetView(s,d,h);let commitments=essentials.reduce((n,o)=>n+o.remaining,0);let budgetReserve=bs.filter(b=>b.protected&&(!b.protectUntil||b.protectUntil<=h||!b.reserveAtEnd)).reduce((n,b)=>n+budgetLeft(s,b),0);let covered=new Set(essentials.map(o=>o.id));let virtual=s.reserves.filter(r=>!r.released).reduce((n,r)=>{if(r.targetId.startsWith('card-cycle:'))return n;let o=obs.find(o=>o.id===r.targetId);let b=bs.find(b=>b.id===r.targetId);let coveredAmount=covered.has(r.targetId)?o.remaining:b?.protected&&(!b.protectUntil||b.protectUntil<=h||!b.reserveAtEnd)?budgetLeft(s,b):0;return n+Math.max(0,effectiveReserve(s,r)-coveredAmount)},0);let cardDebt=C.cardMetrics(s).newDebt;let cardDue=essentials.filter(o=>o.kind==='card_cycle').reduce((n,o)=>n+o.remaining,0);let cardReserve=Math.max(0,cardDebt-cardDue);let raw=balance(s)-commitments-budgetReserve-virtual-cardReserve-(s.settings.safetyBuffer||0);return {date:d,horizon:h,next,obs,essentials,budgets:bs,commitments,budgetReserve,virtual,cardReserve,cardDebt,cardUnbacked:Math.min(cardDebt,Math.max(0,-raw)),raw,safe:Math.max(0,raw),balance:balance(s)}}
export function addMovement(s, input) {
    const t = {...input, id: input.id ?? uid()};
    if (!int(t.amount) || !t.amount) throw Error('Importe positivo requerido');
    if (!validId(t.id) || s.transactions.some(x => x.id === t.id)) throw Error('El movimiento ya existe o su ID es inválido');
    if (!validDate(t.date) || t.date < s.metadata.cutoffDate) throw Error('Fecha inválida o anterior al corte');

    if (t.cardAction === 'purchase') {
        s.transactions.push({...C.preparePurchase(s, t), historical: false});
        return s;
    }

    const cardRefund = t.cardAction === 'refund';
    if (cardRefund || t.promoAction === 'refund') {
        const purchase = s.transactions.find(x => x.id === t.purchaseId && !x.voided && !x.historical);
        const matches = cardRefund
            ? purchase?.cardAction === 'purchase' && purchase.cardId === t.cardId
            : purchase?.type === 'expense' && !purchase.cardId && purchase.affectsBalance!==false
                && (t.debitCardId ? purchase.debitCardId===t.debitCardId : purchase.promoAction==='purchase');
        if (!matches || t.date < purchase.date || t.type !== 'income'
            || (t.refundDestination !== 'bank' && !(cardRefund && t.refundDestination === 'card'))) {
            throw Error('Compra y destino válidos requeridos para el reintegro');
        }
        const already = s.transactions.filter(x => !x.voided && !x.historical && x.purchaseId === t.purchaseId
            && (x.cardAction === 'refund' || x.promoAction === 'refund')).reduce((n, x) => n + x.amount, 0);
        if (already + t.amount > purchase.amount) throw Error('Reintegro superior a compra');
        if (t.debitCardId) t.accountId=purchase.accountId;
        if (t.refundDestination === 'card') {
            s.transactions.push({...t, affectsBalance: false, historical: false});
            return s;
        }
    }

    if (!['income', 'expense', 'transfer'].includes(t.type)) throw Error('Tipo de movimiento inválido');
    if (!s.accounts.some(a => a.id === t.accountId)) throw Error('Cuenta requerida');
    if (t.type !== 'income' && t.amount > accountBalance(s, t.accountId)) throw Error('Saldo insuficiente en la cuenta');
    if (t.type === 'transfer' && (!s.accounts.some(a => a.id === t.toAccountId) || t.toAccountId === t.accountId)) {
        throw Error('Cuenta destino inválida');
    }
    if (t.obligationId) {
        const obligation = obligations(s, addDays(t.date, 366 * 6)).find(o => o.id === t.obligationId);
        if (t.type !== 'expense' || !obligation || t.amount > obligation.remaining) {
            throw Error('Pago inválido o superior a obligación pendiente');
        }
        if (obligation.subscriptionId) {
            t.subscriptionId = obligation.subscriptionId;
            t.subscriptionPeriod = obligation.subscriptionPeriod;
        }
        if (obligation.parentObligationId) t.parentObligationId = obligation.parentObligationId;
        const card = s.cards.find(c => [obligation.cardId, obligation.id, obligation.parentObligationId].includes(c.id));
        if (card) {
            t.cardId = card.id;
            t.cardAction = 'payment';
        }
    } else if (t.cardAction === 'payment') {
        throw Error('Seleccioná el saldo o ciclo al que corresponde el pago');
    }
    s.transactions.push({...t, historical: false, affectsBalance: true});
    return s;
}

export function recordSalary(s, income, debits) {
    if (!int(income.amount) || !Array.isArray(debits)) throw Error('Importe acreditado inválido');
    const ids = new Set();
    for (const debit of debits) {
        const id = debit.obligationId;
        if (ids.has(id) || paid(s, id) || !obligations(s, addDays(income.date, 45)).some(o => o.id === id && o.automatic)) {
            throw Error('Débito automático ya registrado o inválido');
        }
        ids.add(id);
    }
    const next = structuredClone(s);
    const salaryBatchId = uid();
    const gross = income.amount + debits.reduce((sum, debit) => sum + debit.amount, 0);
    addMovement(next, {...income, salaryBatchId, type: 'income', amount: gross});
    for (const debit of debits) {
        addMovement(next, {...debit, salaryBatchId, type: 'expense', date: income.date, accountId: income.accountId});
    }
    return next;
}
export function simulate(s,t,d){let c=structuredClone(s);addMovement(c,t);return overview(c,d)}
export function recommend(s, d) {
    const v = overview(s, d);
    const ordered = [...v.essentials].sort((a,b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
    const other = v.obs.filter(o => !ordered.some(x => x.id === o.id)
        && (o.kind === 'extraordinary' || o.dueDate <= addDays(v.date, 45)));
    let available = Math.max(0, v.balance - v.budgetReserve - v.virtual - v.cardReserve - (s.settings.safetyBuffer || 0));
    let discretionary = Math.max(0, Math.min(v.safe, ...forecast(s, v.date, 30, {includeExpected:false}).map(x => x.cash)));
    let balanceAfter = v.balance;
    return [...ordered, ...other].map(o => {
        const essential = ordered.includes(o);
        const cycle = o.kind === 'card_cycle';
        const verified = !o.minimumUnverified && (!cycle || C.verifiedCyclePayment(s, o));
        const backedCycle = cycle && v.cardUnbacked === 0 && v.raw >= 0;
        const deferred = o.suggestedDate > v.date && (!o.dueDate || o.suggestedDate <= o.dueDate);
        const earmark = essential ? Math.min(o.remaining, available) : 0;
        available -= earmark;
        const cap = !verified || o.automatic || deferred ? 0 : essential ? earmark
            : backedCycle || o.remaining <= discretionary ? o.remaining : 0;
        if (!essential && !backedCycle) discretionary -= cap;
        balanceAfter -= cap;
        let action, reason;
        if (o.automatic) {
            action = essential ? 'Reservar y verificar débito' : 'Esperar débito confirmado';
            reason = 'Registrar solamente después de confirmar el débito';
        } else if (!verified) {
            action = 'Reservar y conciliar extracto';
            reason = 'Confirmá el importe exigido antes de decidir el pago';
        } else if (deferred) {
            action = 'Reservar para la fecha planificada';
            reason = 'El compromiso sigue protegido hasta el pago';
        } else if (cap > 0) {
            action = essential ? (cap === o.remaining ? 'Pagar / reservar' : 'Evaluar pago parcial') : 'Evaluar pago anticipado';
            reason = essential ? 'Vence antes del próximo cobro previsto' : 'Considera los compromisos si se retrasan los cobros a 30 días';
        } else {
            action = 'Esperar / negociar';
            reason = 'Proteger compromisos y liquidez';
        }
        return {...o, recommended:cap, action, reason, after:balanceAfter};
    });
}
export function reserve(s,targetId,amount,name){if(!int(amount)||!amount)throw Error('Reserva inválida');if(targetId.startsWith('card-cycle:'))throw Error('Estos consumos ya tienen reserva automática');const old=s.reserves.find(r=>r.targetId===targetId&&!r.released);if(old){old.amount=amount;old.paidAtCreation=paid(s,targetId)}else s.reserves.push({id:uid(),targetId,amount,name,paidAtCreation:paid(s,targetId)});return s}
export function undo(s,id){let t=s.transactions.find(t=>t.id===id&&!t.historical);if(!t)throw Error('Movimiento no editable');if(t.adjustment)throw Error('Registrá una nueva conciliación para corregir este ajuste');if(t.salaryBatchId){for(const entry of s.transactions.filter(x=>x.salaryBatchId===t.salaryBatchId))entry.voided=true;return s}if((t.promoAction==='purchase'||t.debitCardId&&t.type==='expense')&&s.transactions.some(x=>!x.voided&&!x.historical&&x.purchaseId===id))throw Error('Anulá primero el reintegro vinculado');if(t.cardAction==='purchase'&&s.transactions.some(x=>!x.voided&&!x.historical&&(x.purchaseId===id||x.cardAction==='payment'&&x.cardId===t.cardId)))throw Error('Anulá primero los pagos o reintegros vinculados');t.voided=true;return s}
export function importState(current,incoming){validate(incoming);if(JSON.stringify(current)===JSON.stringify(incoming))return current;return structuredClone(incoming)}

export function forecast(s,d=today(),days=30,{includeExpected=true}={}){let end=addDays(d,days),v=overview(s,d),cash=balance(s)-(s.settings.safetyBuffer||0),out=[],inc=includeExpected?incomes(s,d,end):[],obs=obligations(s,end).filter(o=>o.kind!=='card_cycle'&&o.essential&&o.dueDate&&o.dueDate<=end);let budgetEvents=new Map();const charge=(date,a)=>{if(a>0&&date<=end)budgetEvents.set(date,(budgetEvents.get(date)||0)+a)};for(let m=d.slice(0,7);m<=end.slice(0,7);m=nextMonth(m)){let date=m===d.slice(0,7)?d:monthDate(m,1);for(const b of budgetView(s,date,end)){let full=Math.max(0,(b.monthlyAmount??b.amount)-spent(s,b));let now=budgetLeft(s,b);if(b.reserveAtEnd){charge(b.protectUntil&&b.protectUntil>date?b.protectUntil:date,full)}else{charge(date,now);charge(b.protectUntil&&b.protectUntil>=date?addDays(b.protectUntil,1):date,Math.max(0,full-now))}}}let standalone=s.reserves.filter(r=>!r.released&&!r.targetId.startsWith('card-cycle:')).reduce((n,r)=>{const o=obs.find(o=>o.id===r.targetId),b=v.budgets.find(b=>b.id===r.targetId);const provision=o?.remaining??(b?budgetLeft(s,b):0);return n+Math.max(0,effectiveReserve(s,r)-provision)},0);for(let i=0;i<=days;i++){let date=addDays(d,i);let plus=inc.filter(x=>x.date===date).reduce((n,x)=>n+x.remaining,0);let minus=obs.filter(x=>{const due=x.suggestedDate&&x.suggestedDate<x.dueDate?x.suggestedDate:x.dueDate;return(due<d?d:due)===date}).reduce((n,x)=>n+x.remaining,0)+(budgetEvents.get(date)||0);if(date===d)minus+=standalone+C.cardMetrics(s).newDebt;cash+=plus-minus;out.push({date,plus,minus,cash})}return out}
