import * as E from './engine.mjs';
const sum=rows=>rows.reduce((n,x)=>n+x.amount,0);
const amount=value=>Number.isSafeInteger(value)&&value>=0;
const month=value=>typeof value==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)
    &&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const keyFor=value=>String(value||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
const list=(source)=>Array.isArray(source)?source:Object.entries(source||{}).map(([key,value])=>
    typeof value==='object'&&value!==null?{key,...value}:{key,amount:value});

function migratePlanning(book){
    const plan=book.planning;
    if(!plan)return;
    const remaining=plan.decemberRemaining;
    if(remaining&&typeof remaining==='object'){
        const {period,month:periodMonth,asOf,cutoffDate,budgets,categories,remainingByCategory,items,allocations,...entries}=remaining;
        const periodFallback=period||periodMonth||(asOf||cutoffDate||book.metadata.cutoffDate).slice(0,7);
        for(const item of list(budgets||categories||remainingByCategory||items||allocations||entries)){
            if(!item||typeof item!=='object')continue;
            const key=item.budgetId||item.seriesId||item.id||item.category||item.name||item.key;
            const sourceDate=item.remainingPlanAsOf||item.asOf||asOf||cutoffDate||book.metadata.cutoffDate;
            const period=item.period||item.month||periodFallback;
            const ideal=item.remainingIdeal??item.idealRemaining??item.ideal??item.min??item.available??item.remaining??item.amount;
            const max=item.remainingMax??item.maxRemaining??item.max??ideal;
            if(!key||!day(sourceDate)||!month(period)||!amount(ideal)||!amount(max)||max<ideal)continue;
            const similar=book.budgets.filter(b=>[b.id,b.seriesId,b.category,b.name].some(x=>keyFor(x)===keyFor(key)));
            let target=similar.find(b=>b.period===period);
            const id='legacy-remaining:'+period+':'+key;
            target??=book.budgets.find(b=>b.id===id);
            if(target?.remainingPlanAsOf||target?.legacyRemainingApplied)continue;
            if(!target){
                const prior=similar.filter(b=>b.period<period&&!b.oneOff&&!b.monthOverride).sort((a,b)=>b.period.localeCompare(a.period))[0];
                target={id,seriesId:prior?.seriesId||prior?.id||item.seriesId||key,name:item.name||item.category||prior?.name||key,
                    period,oneOff:true,monthOverride:true,protected:item.protected??prior?.protected??true,
                    amount:0,monthlyAmount:prior?.monthlyAmount??prior?.amount??0,spent:0};
                book.budgets.push(target);
            }
            const beforeCutoff=E.spent({...book,transactions:book.transactions.filter(t=>t.date<sourceDate)},target);
            Object.assign(target,{
                remainingPlanAsOf:sourceDate,remainingIdeal:ideal,remainingMax:max,
                spentAtPlan:item.spentAtPlan??beforeCutoff,legacyRemainingApplied:true
            });
            if(amount(item.monthlyIdeal??item.monthlyTotal))target.monthlyAmount=item.monthlyIdeal??item.monthlyTotal;
            if(amount(item.monthlyMax)&&(target.monthlyAmount??0)<=item.monthlyMax)target.monthlyMax??=item.monthlyMax;
        }
    }
    const savings=plan.savings;
    if(savings&&typeof savings==='object'){
        const start=savings.startDate||savings.fromMonth||savings.month;
        if(month(start?.slice?.(0,7)))savings.startMonth??=start.slice(0,7);
        if(amount(savings.amount??savings.monthly))savings.monthlyAmount??=savings.amount??savings.monthly;
    }
    const health=plan.psychology;
    if(health&&typeof health==='object'&&!Array.isArray(health)&&!health.visits){
        const visits=health.appointments||health.consultations||(health.date&&health.status?[health]:[]);
        if(Array.isArray(visits)&&visits.length)health.visits=visits.map((visit,index)=>({...visit,id:visit.id||'legacy-health:'+index,
            date:visit.date||visit.scheduledDate||null,visitType:visit.visitType||visit.type||'individual'}));
    }
    const loanPlans=plan.paymentPlans||plan.obligationPaymentPlans;
    for(const o of book.obligations){
        const entry=loanPlans?.[o.id], planned=typeof entry==='string'?entry:entry?.date||entry?.plannedDate||entry?.suggestedDate;
        if(day(planned))o.suggestedDate??=planned;
    }
    for(const g of book.goals){
        if(g.private==null&&typeof g.isPrivate==='boolean')g.private=g.isPrivate;
        if(!g.paymentPlan&&Array.isArray(g.milestones))g.paymentPlan=g.milestones;
        for(const [index,m] of (Array.isArray(g.paymentPlan)?g.paymentPlan:[]).entries()){
            m.id??='legacy-goal:'+g.id+':'+index;
            m.date??=m.plannedDate||m.dueDate||null;
            if(m.private==null&&m.isPrivate===true)m.private=true;
        }
    }
}

export function migrate(book){
    const next=structuredClone(book);
    const flags=next.planning||{};
    E.validate(next);
    migratePlanning(next);
    const inferred=new Set(Array.isArray(flags.reconciliationTransferIds)?flags.reconciliationTransferIds:[]);
    for(const account of next.accounts||[]){
        const entry=flags.accountBalancesConfirmed?.[account.id];
        if(!account.reconciliation&&day(entry?.date)&&Number.isSafeInteger(entry.reported??entry.balance??entry.amount)){
            const reported=entry.reported??entry.balance??entry.amount, recorded=E.accountBalance(next,account.id,entry.date);
            account.reconciliation={...entry,reported,recorded,difference:reported-recorded};
        }
    }
    for(const c of next.cards||[]){
        const plan=flags.cardPaymentPlans?.[c.id];
        const planned=typeof plan==='string'?plan:plan?.date||plan?.plannedDate||plan?.suggestedDate;
        if(day(planned))c.plannedSettlementDate??=planned;
        if(plan?.accountId&&next.accounts.some(a=>a.id===plan.accountId))c.settlementAccountId??=plan.accountId;
        if(!c.paymentRestriction&&plan?.restricted===true)c.paymentRestriction={active:true,retryDate:plan.retryDate||null};
    }
    for(const t of next.transactions||[]){
        if(t.type==='transfer'&&inferred.has(t.id)&&!t.verifiedReplacementOf)t.verificationStatus??='inferred_not_confirmed';
        if(t.cardAction==='purchase'&&t.reconciliationOnly){t.cardAction='ledger_adjustment';t.originalCardAction='purchase';}
    }
    return E.validate(next);
}
export function installments(book,card,amount){
    const ledger=E.cardLedger(book,card);
    if(!Number.isSafeInteger(amount)||amount<=0||amount>ledger.debt)throw Error('Importe superior a la deuda o inválido');
    let rest=amount;
    const parts=new Map();
    for(const b of [...ledger.buckets].sort((a,b)=>Number(!!b.opening)-Number(!!a.opening)||(a.due||'9999').localeCompare(b.due||'9999'))){
        const value=Math.min(rest,b.amount);
        if(!value)continue;
        const id=b.opening?card.id:'card-cycle:'+card.id+':'+b.cycle;
        parts.set(id,(parts.get(id)||0)+value);
        rest-=value;
    }
    return [...parts].map(([obligationId,amount])=>({obligationId,amount}));
}
export function settle(book,cardId,accountId,amount,date){
    const next=structuredClone(book), card=next.cards.find(c=>c.id===cardId);
    if(!card||date>E.today()||card.paymentRestriction?.active)throw Error('Verificá tarjeta, restricción y fecha efectiva');
    if(E.accountBalance(next,accountId)<amount)throw Error('Saldo insuficiente');
    const batch=E.uid();
    for(const part of installments(book,card,amount)){
        if(part.obligationId===card.id&&!next.obligations.some(o=>o.id===card.id)){
            // Opening debt can exist without a separate payable in older backups.
            E.addMovement(next,{type:'expense',accountId,amount:part.amount,date,description:'Liquidación de saldo anterior'});
            Object.assign(next.transactions.at(-1),{cardAction:'payment',cardId,obligationId:cardId,settlementBatchId:batch});
        }else E.addMovement(next,{...part,type:'expense',date,accountId,settlementBatchId:batch,description:'Liquidación de tarjeta'});
    }
    return next;
}
export function confirmRoute(book,id,{accountId,toAccountId,date,reference}){
    const next=structuredClone(book), route=next.transactions.find(t=>t.id===id);
    if(!route||route.voided||route.historical||route.type!=='transfer'||!(route.reconciliationOnly||route.verificationStatus==='inferred_not_confirmed')
        ||!reference.trim()||date>E.today())throw Error('Seleccioná una ruta pendiente y su comprobante');
    route.voided=true;
    E.addMovement(next,{type:'transfer',amount:route.amount,accountId,toAccountId,date,reference,verifiedReplacementOf:id});
    route.replacedBy=next.transactions.at(-1).id;
    return next;
}
export function milestoneProgress(book,g){
    const ids=new Set((g.paymentPlan||[]).map(m=>m.id));
    const movements=book.transactions.filter(t=>!t.voided&&(!t.historical||t.historicalSettlement)&&t.type==='expense'
        &&(t.goalId===g.id||t.milestoneId&&ids.has(t.milestoneId)||g.obligationId&&t.obligationId===g.obligationId));
    const reserves=book.reserves.filter(r=>[g.id,g.obligationId,...ids].includes(r.targetId));
    const paid=movements.length?movements.reduce((n,t)=>n+(t.merchantPaid??(t.cardAction==='payment'?0:t.amount)),0):g.paidAmount??0;
    const buckets=book.cards.flatMap(c=>E.cardLedger(book,c).buckets).filter(b=>b.installment&&b.purchase.goalId===g.id);
    const capitalPending=buckets.reduce((n,b)=>n+b.principalRemaining,0);
    const installmentPaid=buckets.reduce((n,b)=>n+(b.paid||0),0);
    const installmentPending=buckets.reduce((n,b)=>n+b.amount,0);
    const reserved=reserves.length?reserves.filter(r=>!r.released).reduce((n,r)=>n+E.effectiveReserve(book,r),0):g.reservedAmount??0;
    const amount=g.agreedTotal??g.amount??book.obligations.find(o=>o.id===g.obligationId)?.amount??null;
    return {amount,paid,capitalPending,installmentPaid,installmentPending,reserved,toPay:amount==null?null:Math.max(0,amount-paid),toFund:amount==null?null:Math.max(0,amount-paid-reserved)};
}
export function debtPlan(book,date,method,extra){
    const loans=book.loans.filter(l=>!['paid','refinanced','archived','cancelled'].includes(l.status));
    const rows=loans.map(l=>({principal:l.settlementBalance??l.outstandingPrincipal,rate:l.rateTan,
        payment:l.monthlyPayment??l.installmentAmount,fees:l.monthlyFees??0}));
    if(!rows.length||rows.some(l=>![l.principal,l.rate,l.payment].every(n=>Number.isFinite(n)&&n>=0)||!l.payment))
        return {warning:'Faltan saldo, tasa o cuota para estimar la cancelación.'};
    function simulate(extraAmount){
        const balances=rows.map(l=>l.principal), points=[balances.reduce((a,b)=>a+b,0)];
        const budget=rows.reduce((a,l)=>a+l.payment,extraAmount);
        for(let n=1;n<=600&&points.at(-1)>0;n++){
            let available=budget;
            for(const [i,l] of rows.entries())if(balances[i]>0){
                balances[i]+=Math.round(balances[i]*l.rate/1200)+l.fees;
                const payment=Math.min(l.payment,balances[i]);
                balances[i]-=payment;available-=payment;
            }
            const order=rows.map((_,i)=>i).sort((a,b)=>method==='snowball'?balances[a]-balances[b]:rows[b].rate-rows[a].rate);
            for(const i of order){const p=Math.min(available,balances[i]);balances[i]-=p;available-=p;}
            points.push(balances.reduce((a,b)=>a+b,0));
        }
        return points;
    }
    const points=simulate(extra),base=simulate(0);
    if(points.at(-1)>0)return {warning:'El escenario no cancela el saldo en el horizonte simulado.'};
    let end=date.slice(0,7);
    for(let n=1;n<points.length;n++)end=E.nextMonth(end);
    return {end,points,saved:base.at(-1)===0?base.length-points.length:null};
}

export function accountProjection(book,from,through,scenario='base'){
    const rows=new Map(book.accounts.map(a=>[a.id,{name:a.alias||a.name,current:E.accountBalance(book,a.id),incoming:0,outgoing:0}]));
    const other={name:'Sin cuenta asignada',current:0,incoming:0,outgoing:0};
    const incomes=E.incomes(book,from,through,{scenario});
    for(const i of incomes)(rows.get(i.accountId)||other).incoming+=i.remaining;
    for(const o of E.obligations(book,through,{maximum:scenario==='maximum'})){
        if(!o.essential||!o.dueDate)continue;
        if(o.kind==='card_cycle'&&o.financedAmount){
            for(const part of o.allocations)if(o.dueDate<=through)(rows.get(part.accountId)||other).outgoing+=part.amount;
            if(o.dueDate<=through)other.outgoing+=o.remaining-o.financedAmount;
            continue;
        }
        let date=scenario==='plan'?o.suggestedDate||o.dueDate:o.dueDate,accountId=o.accountId;
        if(o.collectionMode==='salary_withheld_at_credit'){
            const salary=incomes.find(i=>i.sourceId===o.salarySourceId&&i.date?.slice(0,7)===o.dueDate.slice(0,7));
            if(!salary)continue;
            accountId=salary.accountId;date=salary.date;
        }
        if(date<=through)(rows.get(accountId)||other).outgoing+=o.remaining;
    }
    return [...rows.values(),other].map(r=>({...r,projected:r.current+r.incoming-r.outgoing}));
}
