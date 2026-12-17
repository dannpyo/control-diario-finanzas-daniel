import * as E from './engine.mjs';

export const accountTypes = {bank:'Bancaria', savings:'Ahorro', cash:'Efectivo', other:'Otra'};
export const isAmount = value => Number.isSafeInteger(value) && value >= 0;
export const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && E.addDays(value, 0) === value;

export const accountLabel = account => account?.alias?.trim?.() || account?.name || 'Cuenta';

export function orderedAccounts(accounts) {
    const order = a=>Number.isSafeInteger(a.displayOrder) && a.displayOrder>=0 ? a.displayOrder : Infinity;
    return [...accounts].sort((a,b)=>order(a)-order(b));
}

export function homeAccounts(accounts) {
    const visible = orderedAccounts(accounts).filter(a=>!a.archived && a.showOnHome!==false);
    const favorites = visible.filter(a=>a.favorite===true);
    return favorites.length ? favorites : visible.slice(0,3);
}

export function accountPosition(book, account, date) {
    const real = E.accountBalance(book,account.id);
    const lastMovement = accountMovements(book,account.id).find(t=>!t.historical && !t.voided && t.affectsBalance!==false);
    const lastReconciliation = account.reconciliation;
    const updated = [book.metadata.cutoffDate,account.updatedAt,lastMovement?.date,lastReconciliation?.date]
        .filter(validDay).sort().at(-1);
    const reconciled = lastReconciliation?.date===date && real===lastReconciliation.reported;
    return {real,updated,reconciled};
}

export function assignIncomeDestination(book, id, accountId, date) {
    const pending = E.incomes(book,date,E.addDays(date,62),{includePending:true}).some(i=>i.id===id);
    if (!pending) throw Error('El ingreso previsto ya no está pendiente');
    if (accountId && !book.accounts.some(a=>a.id===accountId && !a.archived)) throw Error('Elegí una cuenta activa');
    const next = structuredClone(book);
    const scheduled = next.incomes.scheduled.find(i=>i.id===id);
    if (scheduled) {
        scheduled.accountId=accountId||null;
        if (next.incomes.accountTargets && Object.hasOwn(next.incomes.accountTargets,id)) delete next.incomes.accountTargets[id];
    } else next.incomes.accountTargets={...next.incomes.accountTargets,[id]:accountId||null};
    return next;
}

export function reconcile(book, accountId, amount, date, note = '',reference='') {
    const account = book.accounts.find(a => a.id === accountId);
    if (!account || !isAmount(amount) || !validDay(date) || date < book.metadata.cutoffDate
        || date > E.today() || (account.reconciliation?.date ?? '') > date) {
        throw Error('Cuenta, fecha o saldo informado inválido');
    }
    const next = structuredClone(book);
    const target = next.accounts.find(a => a.id === accountId);
    const recorded = E.accountBalance(book, accountId, date);
    const difference = amount - recorded;
    const id = difference ? E.uid() : null;
    if (difference) E.addMovement(next, {
        id, type:difference > 0 ? 'income' : 'expense', amount:Math.abs(difference), accountId, date,
        adjustment:true, description:note || 'Ajuste de conciliación'
    });
    target.reconciliation = {date, reported:amount, recorded, difference, movementId:id, note, ...(reference?{reference}:{})};
    target.reconciliationHistory = [...(target.reconciliationHistory || []), target.reconciliation];
    return next;
}

export function accountMovements(book, id) {
    return book.transactions.filter(t => t.accountId === id || t.type === 'transfer' && t.toAccountId === id)
        .sort((a,b) => (b.date || '').localeCompare(a.date || '') || (b.time || '').localeCompare(a.time || ''));
}

export function accountTotals(book, id, month) {
    const totals = {income:0, expense:0, received:0, sent:0, adjustment:0};
    for (const t of accountMovements(book,id)) {
        if (t.voided || t.historical || t.affectsBalance === false || !t.date?.startsWith(month)) continue;
        if(t.adjustment||t.reconciliationOnly)totals.adjustment+=t.type==='income'||t.toAccountId===id?t.amount:-t.amount;
        else if (t.type === 'transfer') totals[t.toAccountId === id ? 'received' : 'sent'] += t.amount;
        else totals[t.type] += t.amount;
    }
    return totals;
}

export function historicalPayment(book, obligation, fields) {
    const {date, amount, accountId, cardId, paymentMethod, description} = fields;
    if (obligation) obligation = E.obligations(book,E.addDays(E.today(),366*6)).find(o=>o.id===obligation.id);
    if (!validDay(date) || date > book.metadata.cutoffDate || !isAmount(amount) || !amount
        || !obligation || obligation.kind === 'card_cycle' || amount > obligation.remaining) {
        throw Error('Fecha posterior al corte o importe superior al pendiente');
    }
    if (book.transactions.some(t => t.historicalSettlement && t.obligationId === obligation.id
        && t.date === date && t.amount === amount)) throw Error('El pago histórico ya fue registrado');
    if (accountId && !book.accounts.some(a=>a.id===accountId) || cardId && !book.cards.some(c=>c.id===cardId)) {
        throw Error('El medio seleccionado no existe');
    }
    const next = structuredClone(book);
    next.transactions.push({
        id:E.uid(), type:'expense', date, amount, accountId, cardId, paymentMethod, description,
        obligationId:obligation.id, parentObligationId:obligation.parentObligationId || obligation.minimumOf,
        historical:true, affectsBalance:false, historicalSettlement:true
    });
    return next;
}

export const editable = t => t && !t.voided && !t.historical && !t.adjustment && !t.salaryBatchId && !t.settlementBatchId && !t.reconciliationOnly && !t.goalPurchaseId;
const cardSensitive = t => t.cardAction || t.promotionId || t.promoAction || t.subscriptionId || t.debitCardId;

export function editMovement(book, id, patch) {
    const index = book.transactions.findIndex(t => t.id === id);
    const original = book.transactions[index];
    if (!editable(original)) throw Error('Este movimiento no admite edición');
    const next = structuredClone(book);
    const candidate = {...original};
    for (const key of ['description','category','budgetId']) if (Object.hasOwn(patch,key)) candidate[key] = patch[key];
    if(candidate.category!==original.category)candidate.originalCategory=original.originalCategory??original.category??null;
    const accounting = ['date','amount','paymentMethod','accountId','toAccountId','obligationId'];
    const changesLedger = accounting.some(key => Object.hasOwn(patch,key) && original[key] !== patch[key]);
    if (changesLedger) {
        if (cardSensitive(original) || original.affectsBalance === false
            || book.transactions.some(t => !t.voided && t.purchaseId === id)) {
            throw Error('La fecha, importe, cuenta y medio están protegidos por vínculos contables');
        }
        for (const key of accounting) if (Object.hasOwn(patch,key)) candidate[key] = patch[key];
        if (candidate.date > E.today()) throw Error('La fecha efectiva no puede ser futura');
        if (candidate.obligationId !== original.obligationId) {
            delete candidate.parentObligationId;
            if (candidate.obligationId?.startsWith('card-cycle:')
                || book.cards.some(c => c.id === candidate.obligationId)) throw Error('Usá el flujo de pago de tarjeta');
        }
        next.transactions.splice(index,1);
        E.addMovement(next,candidate);
        const corrected = next.transactions.pop();
        if (corrected.cardAction) throw Error('Usá el flujo de pago de tarjeta');
        next.transactions.splice(index,0,corrected);
        for (const accountId of new Set([original.accountId,original.toAccountId,corrected.accountId,corrected.toAccountId].filter(Boolean))) {
            const before=E.accountBalance(book,accountId);
            const after=E.accountBalance(next,accountId);
            if (after<0 && after<before) throw Error('La corrección deja una cuenta con saldo insuficiente');
        }
    } else {
        next.transactions[index] = candidate;
    }
    const before = {...original};
    delete before.edits;
    next.transactions[index].edits = [...(original.edits || []), {at:new Date().toISOString(), before}];
    return next;
}

export function paymentCandidates(book, obligation) {
    return book.transactions.filter(t => editable(t) && !cardSensitive(t) && !t.obligationId
        && t.type === 'expense' && t.affectsBalance !== false && t.amount <= obligation.remaining)
        .map(t => {
            const close = obligation.dueDate && Math.abs(Date.parse(t.date) - Date.parse(obligation.dueDate)) <= 7 * 864e5;
            const match = obligation.name && t.description?.toLowerCase().includes(obligation.name.toLowerCase());
            return {transaction:t, score:Number(t.amount === obligation.remaining)*2 + Number(Boolean(close)) + Number(Boolean(match))*2};
        }).sort((a,b) => b.score-a.score || b.transaction.date.localeCompare(a.transaction.date));
}

export function goalProgress(book, goal) {
    const obligation = book.obligations.find(o => o.id === goal.obligationId);
    const paid = obligation ? E.paid(book,obligation.id) : 0;
    const complete = obligation && (obligation.status === 'paid' || obligation.status !== 'cancelled' && E.left(book,obligation) === 0);
    const reserved = complete ? 0 : E.reserved(book,goal.obligationId || goal.id);
    const amount = goal.amount ?? obligation?.amount ?? null;
    const saved = complete ? (amount ?? paid) : paid + reserved;
    return {
        amount, saved, reserved,
        remaining:amount === null ? null : Math.max(0,amount-saved),
        percent:amount > 0 ? Math.min(100,Math.round(saved/amount*100)) : 0,
        status:goal.status === 'archived' ? 'archived' : complete ? 'completed' : goal.status || (saved ? 'progress' : 'pending')
    };
}

export function subscriptionCost(sub) {
    return Number(sub.amount ?? sub.realMonthlyAmount ?? 0) + Number(sub.taxAmount ?? 0) + Number(sub.extraAmount ?? 0);
}

export function subscriptionTotals(book) {
    const annual = book.subscriptions.filter(s => !['cancelled','paused','archived','inactive'].includes(s.status))
        .reduce((total,s) => total + subscriptionCost(s) * (s.frequency === 'annual' ? 1 : 12),0);
    return {annual, monthly:Math.round(annual/12)};
}

export function chargeSubscription(book, id, fields) {
    const sub = book.subscriptions.find(s => s.id === id);
    if (!sub || !isAmount(fields.amount) || !fields.amount || !validDay(fields.date) || fields.date > E.today()) {
        throw Error('Fecha o importe del cargo inválido');
    }
    if (fields.historical && fields.date > book.metadata.cutoffDate) throw Error('El cargo histórico debe ser anterior o del corte');
    const period = fields.period || (sub.frequency === 'annual' ? fields.date.slice(0,4) : fields.date.slice(0,7));
    if (!(sub.frequency === 'annual' ? /^\d{4}$/ : /^\d{4}-(0[1-9]|1[0-2])$/).test(period)) {
        throw Error('Periodo de renovación inválido');
    }
    if (book.transactions.some(t => !t.voided && t.subscriptionId === id && (t.subscriptionPeriod||t.date?.slice(0,sub.frequency==='annual'?4:7)) === period)) {
        throw Error('Ya existe un cargo para ese periodo de renovación');
    }
    const next = structuredClone(book);
    const {historical,date,amount,accountId,cardId,budgetId} = fields;
    const movement = {type:'expense',amount,date,accountId,cardId,budgetId,
        subscriptionId:id, subscriptionPeriod:period, description:sub.name || 'Suscripción'};
    if (historical) next.transactions.push({...movement,id:E.uid(),historical:true,affectsBalance:false});
    else E.addMovement(next,{...movement, cardAction:cardId ? 'purchase' : undefined});
    return next;
}

export function subscriptionCharges(book, id) {
    return book.transactions.filter(t => t.subscriptionId === id && !t.voided)
        .sort((a,b) => (b.date || '').localeCompare(a.date || ''));
}

export function nextSubscriptionRenewal(book, sub) {
    if (!validDay(sub.nextChargeDate) || ['cancelled','paused','archived','inactive'].includes(sub.status)) return null;
    const annual = sub.frequency === 'annual';
    const day = Number(sub.nextChargeDate.slice(8));
    let month = sub.nextChargeDate.slice(0,7);
    const charges = subscriptionCharges(book,sub.id);
    const length = annual ? 4 : 7;
    const expected = subscriptionCost(sub);
    for (;;) {
        const period = month.slice(0,length);
        const id = `subscription:${sub.id}:${period}`;
        const posted = charges.some(t=>(t.subscriptionPeriod || t.date?.slice(0,length)) === period && t.obligationId !== id);
        const fullyPaid = expected>0 && E.paid(book,id)>=expected;
        if (!posted && !fullyPaid) return E.monthDate(month,day);
        if (annual) month = (Number(month.slice(0,4))+1)+month.slice(4);
        else month = E.nextMonth(month);
    }
}

export function addLoanInstallment(book, loanId, fields) {
    const loan = book.loans.find(l=>l.id===loanId);
    const {date, amount, principal, interest, tax, expectedDebitDate, dueDateEstimated, automatic} = fields;
    if (!loan || loan.status==='refinanced' || !validDay(date) || !isAmount(amount) || amount===0
        || [principal,interest,tax].some(value=>value!=null&&!isAmount(value))
        || (principal||0)+(interest||0)+(tax||0)>amount
        || (expectedDebitDate&&!validDay(expectedDebitDate))) throw Error('Cuota o desglose inválidos');
    const next=structuredClone(book);
    const target=next.loans.find(l=>l.id===loanId);
    const id='loan:'+loanId+':'+E.uid();
    const installment={id,date,amount,principal,interest,tax,expectedDebitDate,dueDateEstimated,automatic};
    target.paymentSchedule=[...(target.paymentSchedule||[]),installment];
    next.obligations.push({id,loanId,sourceId:loanId,name:loan.name+' · cuota',amount,dueDate:date,
        dueDateEstimated,expectedDebitDate,essential:true,automatic,status:'pending'});
    return next;
}

export function scheduleEntries(book, from, through) {
    const items = [];
    const append = (date, label, type, id, amount) => {
        if (date && date >= from && date <= through) items.push({date,label,type,id,amount});
    };
    const upcoming=E.incomes(book,from,through);
    for (const o of E.obligations(book,through)) {
        append(o.dueDate,o.name,o.dueDateEstimated ? 'Fecha estimada' : 'Vencimiento',o.id,o.remaining);
        append(o.suggestedDate,o.name,'Pago planificado',o.id,o.remaining);
        if(o.collectionMode==='salary_withheld_at_credit'){
            const salary=upcoming.find(i=>i.sourceId===o.salarySourceId&&i.date.slice(0,7)===o.dueDate?.slice(0,7)
                &&(o.salaryPayoutId==null||i.payoutId===o.salaryPayoutId));
            append(salary?.date,o.name,'Retención al acreditar salario',o.id,o.remaining);
        }else append(o.expectedDebitDate || (o.automatic ? o.dueDate : null),o.name,'Débito previsto',o.id,o.remaining);
    }
    for (const t of book.transactions) {
        if (!t.voided && (t.obligationId || t.cardAction === 'payment')) {
            append(t.date,t.description || 'Pago','Pago efectivo',t.obligationId,t.amount);
        }
    }
    for (const card of book.cards) append(card.plannedSettlementDate||card.recommendedPaymentDate,card.name,'Fecha sugerida de liquidación',card.id,E.cardLedger(book,card).debt);
    for(const g of book.goals.filter(g=>!['archived','completed','paused'].includes(g.status))){
        for(const m of g.paymentPlan||[]){
            const paid=book.transactions.filter(t=>!t.voided&&t.type==='expense'&&t.milestoneId===m.id&&m.id).reduce((n,t)=>n+t.amount,0);
            if(m.amount==null||paid<m.amount)append(m.date,g.name+' · '+m.name,'Hito de objetivo',m.id,m.amount==null?null:m.amount-paid);
        }
    }
    for (const i of upcoming) append(i.date,i.name,'Acreditación prevista',null,i.remaining);
    return items.sort((a,b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type));
}
