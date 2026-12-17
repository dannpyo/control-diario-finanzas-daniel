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

export const editable = t => t && !t.voided && !t.historical && !t.adjustment && !t.reconciliationOnly
    && t.cardAction!=='ledger_adjustment' && t.verificationStatus!=='inferred_not_confirmed';
const cardSensitive = t => t.cardAction || t.promotionId || t.promoAction || t.subscriptionId || t.debitCardId
    || t.salaryBatchId || t.settlementBatchId || t.goalPurchaseId;

const descriptive=['description','category','budgetId'];
const accounting=['date','amount','paymentMethod','accountId','toAccountId','obligationId'];
const same=(a,b)=> (a??null)===(b??null);

export function editFields(t) {
    if(!editable(t))return [];
    if(t.salaryBatchId)return ['date','amount','accountId'];
    if(t.settlementBatchId)return ['date','accountId'];
    if(t.goalPurchaseId)return t.cardAction==='purchase'?[]:['accountId'];
    if(t.cardAction==='refund'||t.promoAction==='refund')return ['date','amount',...(t.refundDestination==='bank'&&!t.debitCardId?['accountId']:[])];
    if(t.promotionId||t.promoAction)return t.cardAction||t.debitCardId?[]:['accountId'];
    if(t.cardAction==='purchase')return ['date','amount'];
    if(t.cardAction==='payment')return ['date','amount','accountId'];
    if(t.debitCardId)return ['date','amount'];
    if(t.subscriptionId)return ['date','amount','accountId','paymentMethod'];
    if(t.affectsBalance===false)return [];
    return accounting.filter(k=>(k!=='toAccountId'||t.type==='transfer')&&(k!=='obligationId'||t.type==='expense'));
}

function checkAccountHistory(book,next,entries){
    const ids=new Set(entries.flatMap(t=>[t.accountId,t.toAccountId]).filter(Boolean));
    for(const id of ids){
        const changedDates=entries.filter(t=>t.accountId===id||t.toAccountId===id).map(t=>t.date).sort();
        const dates=[...new Set(E.active(next).concat(E.active(book)).filter(t=>(t.accountId===id||t.toAccountId===id)&&t.date>=changedDates[0]).map(t=>t.date))];
        for(const d of dates){
            const after=E.accountBalance(next,id,d);
            if(after<0&&after<E.accountBalance(book,id,d))throw Error('La corrección deja una cuenta con saldo insuficiente en '+d);
        }
    }
}

function checkLinks(book,next,entries){
    for(const t of entries){
        if(t.cardAction==='purchase'){
            const reimbursements=next.transactions.filter(r=>!r.voided&&!r.historical&&r.purchaseId===t.id);
            if(reimbursements.some(r=>r.date<t.date)||reimbursements.reduce((n,r)=>n+r.amount,0)>t.amount)
                throw Error('La corrección es incompatible con reintegros ya registrados');
        }
        if(t.salaryBatchId){
            const batch=next.transactions.filter(r=>!r.voided&&r.salaryBatchId===t.salaryBatchId);
            const income=batch.find(r=>r.type==='income');
            const debits=batch.filter(r=>r.type==='expense');
            if(!income||income.amount<debits.reduce((n,r)=>n+r.amount,0)
                ||debits.some(r=>r.accountId!==income.accountId||r.date!==income.date))throw Error('El lote salarial quedaría descuadrado');
        }
    }
    const impacted=new Set(entries.flatMap(t=>[t.cardId]).filter(Boolean));
    for(const id of impacted){
        const card=book.cards.find(c=>c.id===id);
        const before=E.cardLedger(book,card),after=E.cardLedger(next,card);
        if(after.limitUsed>Math.max(before.limitUsed,card.creditLimit??Infinity))throw Error('La corrección excede el límite de la tarjeta');
        if(after.credit>before.credit)throw Error('La corrección deja un pago registrado por encima de la deuda del ciclo');
    }
}

function replaceMovements(book,changes,{undo=false,undoOf}={}){
    const next=structuredClone(book),ids=new Set(changes.map(x=>x.before.id));
    next.transactions=next.transactions.filter(t=>!ids.has(t.id));
    const checked=new Map();
    for(const {before,after} of changes){
        const changed=accounting.filter(k=>!same(before[k],after[k]));
        const t={...after};
        if(changed.length){
            if(!validDay(t.date)||t.date>E.today()||t.date<book.metadata.cutoffDate||!isAmount(t.amount)||!t.amount)
                throw Error('Fecha o importe de la corrección inválidos');
            if(t.salaryBatchId&&t.date.slice(0,7)!==before.date.slice(0,7))
                throw Error('Seleccioná una fecha del mismo mes para conservar las retenciones vinculadas');
            if(t.cardAction==='purchase'&&book.cards.find(c=>c.id===t.cardId)?.statements?.some(st=>st.cycle===before.cardCycle))
                throw Error('El ciclo tiene un extracto conciliado. Corregí el cargo mediante un ajuste o reintegro');
            if(t.parentObligationId&&t.obligationId!==before.obligationId)delete t.parentObligationId;
            if(!before.cardAction&&(t.obligationId?.startsWith('card-cycle:')||book.cards.some(c=>c.id===t.obligationId)))
                throw Error('Usá el flujo de pago de tarjeta');
            if(t.cardAction==='payment'&&t.obligationId===t.cardId&&!book.obligations.some(o=>o.id===t.cardId)){
                // Opening balance may have no payable record.
                if(E.cardLedger(next,book.cards.find(c=>c.id===t.cardId)).oldDebt<t.amount)throw Error('Pago superior al saldo anterior');
                next.transactions.push(t);
            }else{
                // Revalidate the original instrument, links and limits with the corrected values.
                E.addMovement(next,t);
            }
            const posted=next.transactions.at(-1);
            if(posted.cardId!==t.cardId||posted.cardAction!==t.cardAction)
                throw Error('La corrección cambiaría el instrumento contable');
            checked.set(t.id,posted);
        }else{
            next.transactions.push(t);
            checked.set(t.id,t);
        }
    }
    const at=new Date().toISOString(), correctionId=E.uid();
    next.transactions=book.transactions.map(t=>{
        const changed=checked.get(t.id);
        if(!changed)return t;
        const {edits,...before}=t;
        return {...changed,edits:[...(edits||[]),{at,before,correctionId,...(undo?{undoOf}:{} )}]};
    });
    checkAccountHistory(book,next,changes.flatMap(x=>[x.before,x.after]));
    checkLinks(book,next,[...checked.values()]);
    return E.validate(next);
}

export function editMovement(book,id,patch,{confirmLinks=false}={}){
    const original=book.transactions.find(t=>t.id===id);
    if(!editable(original))throw Error('Este movimiento no admite edición');
    const candidate={...original};
    for(const k of [...descriptive,...accounting])if(Object.hasOwn(patch,k))candidate[k]=patch[k];
    if(candidate.category!==original.category)candidate.originalCategory=original.originalCategory??original.category??null;
    const changed=accounting.filter(k=>!same(original[k],candidate[k]));
    if(!changed.length&&descriptive.every(k=>same(candidate[k],original[k])))return book;
    if(changed.some(k=>!editFields(original).includes(k))||changed.length&&cardSensitive(original)&&!confirmLinks)
        throw Error('Los campos contables están protegidos por los vínculos de esta operación');
    const changes=[{before:original,after:candidate}];
    const batchKey=original.salaryBatchId?'salaryBatchId':original.settlementBatchId?'settlementBatchId':null;
    if(batchKey&&(changed.includes('date')||changed.includes('accountId'))){
        for(const t of book.transactions.filter(t=>t.id!==id&&!t.voided&&t[batchKey]===original[batchKey])){
            if(!editable(t))throw Error('La corrección requiere un lote íntegro');
            changes.push({before:t,after:{...t,date:candidate.date,accountId:candidate.accountId}});
        }
    }
    if(batchKey==='salaryBatchId')changes.sort((a,b)=>Number(b.after.type==='income')-Number(a.after.type==='income'));
    return replaceMovements(book,changes);
}

export function undoMovementEdit(book,id){
    const source=book.transactions.find(t=>t.id===id), last=source?.edits?.at(-1);
    if(!editable(source)||!last?.before||last.undoOf)throw Error('No hay una corrección pendiente de revertir');
    const group=last.correctionId?book.transactions.filter(t=>t.edits?.some(e=>e.correctionId===last.correctionId)):[source];
    if(group.some(t=>!editable(t)||t.edits.at(-1).correctionId!==last.correctionId))throw Error('Hubo otra corrección en este lote');
    return replaceMovements(book,group.map(t=>({before:t,after:{...t.edits.at(-1).before}}))
        .sort((a,b)=>Number(b.after.type==='income')-Number(a.after.type==='income')),{undo:true,undoOf:last.correctionId||last.at});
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
