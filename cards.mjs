// Pure card ledger; no network or real account details.
const live=s=>s.transactions.filter(t=>!t.historical&&!t.voided);
const int=n=>Number.isSafeInteger(n)&&n>=0;
const next=m=>{let [y,k]=m.split('-').map(Number);return new Date(Date.UTC(y,k,1)).toISOString().slice(0,7)};
const md=(m,d)=>{let [y,k]=m.split('-').map(Number);return m+'-'+String(Math.min(d,new Date(Date.UTC(y,k,0)).getUTCDate())).padStart(2,'0')};
export function cycleForMonth(card,month){
    const statement=card.statements?.find(s=>s.cycle===month);
    const closing=card.closingDay?md(month,card.closingDay):null;
    const usualDue=card.dueDay&&card.closingDay?md(card.dueDay<=card.closingDay?next(month):month,card.dueDay):null;
    return {cycle:month,closing,due:statement?.dueDate||usualDue,estimated:!statement?.dueDate};
}
export function cycle(card,date){
    let month=date.slice(0,7);
    if(card.closingDay&&date>md(month,card.closingDay))month=next(month);
    const result=cycleForMonth(card,month);
    if(!result.closing||!result.due)throw Error('Confirmá días de cierre y vencimiento primero');
    return result;
}

export function correctPurchaseCycle(book,id,month,date){
    const purchase=live(book).find(t=>t.id===id&&t.cardAction==='purchase'&&!t.financing);
    if(!purchase||!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('Seleccioná una compra y un ciclo válidos');
    if(purchase.cardCycle===month)return book;
    const dependencies=purchaseDependencies(book,[purchase]);
    if(dependencies.length)throw Error('Revisá los pagos o reintegros vinculados '+dependencies.map(d=>d.movement.id).join(', '));
    const card=book.cards.find(c=>c.id===purchase.cardId),target=cycleForMonth(card,month);
    const targetId='card-cycle:'+card.id+':'+month;
    if(!target.closing||!target.due||target.closing<purchase.date||target.due<purchase.date
        ||book.reserves.some(r=>!r.released&&r.targetId===targetId)
        ||live(book).some(t=>t.obligationId===targetId&&t.cardAction==='payment'))
        throw Error('Revisá el extracto, los pagos y las reservas del ciclo de destino');
    const revised=structuredClone(book),t=revised.transactions.find(t=>t.id===id);
    t.cycleHistory=[...(t.cycleHistory||[]),{cycle:t.cardCycle,due:t.cardDueDate,closing:t.cardClosingDate,changedOn:date}];
    Object.assign(t,{cardCycle:month,cardDueDate:target.due,cardClosingDate:target.closing});
    return revised;
}
export function cardLedger(s,c,trace){
    const buckets=[];
    let credit=0;
    const opening=s.obligations.find(o=>o.id===c.id), openingAmount=c.currentDebt??opening?.amount??0;
    if(openingAmount>0)buckets.push({id:c.id,amount:openingAmount,opening:true,due:opening?.dueDate||c.nextDueDate||null});
    function apply(amount,list,kind,movement){
        for(const b of list){
            const applied=Math.min(amount,b.amount);
            if(applied&&trace)trace(movement,b);
            b.amount-=applied;
            if(b.installment)b[kind]=(b[kind]||0)+applied;
            amount-=applied;
        }
        return amount;
    }
    for(const t of live(s)){
        if(t.cardId!==c.id&&!(t.type==='expense'&&(t.obligationId===c.id||t.parentObligationId===c.id)))continue;
        if(t.cardAction==='purchase'||t.cardAction==='ledger_adjustment'){
            const items=t.financing?.schedule?.map(p=>({...p,installment:true}))||
                [{amount:t.amount,cycle:t.cardCycle,due:t.cardDueDate,closing:t.cardClosingDate}];
            for(const item of items){
                const applied=Math.min(credit,item.amount);
                credit-=applied;
                buckets.push({...item,id:t.id,original:item.amount,amount:item.amount-applied,credited:applied,purchase:t});
            }
        }else if(t.cardAction==='refund'&&t.refundDestination==='card'){
            const order=[...buckets].sort((a,b)=>Number(b.id===t.purchaseId)-Number(a.id===t.purchaseId));
            credit+=apply(t.amount,order,'credited',t);
        }else if(t.cardAction==='payment'||t.type==='expense'&&!t.cardAction){
            const target=t.obligationId;
            const eligible=target?.startsWith('card-cycle:')?buckets.filter(b=>b.cycle===target.split(':').at(-1))
                :target===c.id||t.parentObligationId===c.id?buckets.filter(b=>b.opening):buckets;
            credit+=apply(t.amount,eligible,'paid',t);
        }
    }
    let debt=0,newDebt=0,oldDebt=0,limitUsed=0,installmentDebt=0;
    for(const b of buckets){
        debt+=b.amount;
        if(b.opening)oldDebt+=b.amount;
        else newDebt+=b.amount;
        if(b.installment){
            const discharged=b.original-b.amount;
            const remaining=total=>total-Number(BigInt(total)*BigInt(discharged)/BigInt(b.original));
            b.principalRemaining=remaining(b.capital);
            b.limitRemaining=remaining(b.creditRelease);
            limitUsed+=b.limitRemaining;
            installmentDebt+=b.amount;
        }else limitUsed+=b.amount;
    }
    return {buckets,credit,debt,newDebt,oldDebt,installmentDebt,limitUsed,
        available:Math.max(0,(c.creditLimit||0)-limitUsed-(c.pendingUnrecordedAmount||0))};
}

export function cardObligations(s){
    return s.cards.flatMap(c=>{
        const groups=new Map();
        for(const bucket of cardLedger(s,c).buckets.filter(b=>!b.opening&&b.amount)){
            const g=groups.get(bucket.cycle)||{amount:0,financedAmount:0,due:bucket.due,closing:bucket.closing,allocations:[]};
            g.amount+=bucket.amount;
            if(bucket.due&&(!g.due||bucket.due<g.due))g.due=bucket.due;
            if(bucket.installment){
                g.financedAmount+=bucket.amount;
                g.allocations.push({amount:bucket.amount,goalId:bucket.purchase.goalId,milestoneId:bucket.purchase.milestoneId,
                    accountId:bucket.purchase.financing.accountId});
            }
            groups.set(bucket.cycle,g);
        }
        return [...groups].map(([m,g])=>{
            const st=c.statements?.find(x=>x.cycle===m);
            return {id:'card-cycle:'+c.id+':'+m,sourceId:c.id,cardId:c.id,name:c.name+' · consumos '+m,
                amount:g.amount,remaining:g.amount,financedAmount:g.financedAmount,allocations:g.allocations,
                dueDate:st?.dueDate||g.due,kind:'card_cycle',essential:true,status:'pending',
                verificationStatus:st?.dueDate?'statement_reviewed':'estimated',closing:g.closing};
        });
    });
}
export function cardMetrics(s){let cards=s.cards.map(c=>({...c,...cardLedger(s,c)}));return {cards,newDebt:cards.reduce((n,c)=>n+c.newDebt,0),oldDebt:cards.reduce((n,c)=>n+c.oldDebt,0),limit:cards.reduce((n,c)=>n+(c.creditLimit||0),0),available:cards.reduce((n,c)=>n+c.available,0),unknown:cards.filter(c=>c.currentDebt==null).length}}
export function validateFinancing(t){
    if(!t.financing)return;
    const {schedule,principal,limitBasis,version}=t.financing;
    if(t.cardAction!=='purchase'||version!==1||!t.goalId||!Array.isArray(schedule)||!schedule.length||schedule.length>120
        ||!int(principal)||!['principal','total'].includes(limitBasis)
        ||schedule.some(p=>!int(p.amount)||!p.amount||!int(p.capital)||!int(p.creditRelease)||!/^[0-9]{4}-[0-9]{2}$/.test(p.cycle)
            ||typeof p.due!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(p.due)||!Number.isFinite(Date.parse(p.due))
            ||new Date(p.due).toISOString().slice(0,10)!==p.due||p.due<t.date)
        ||schedule.some((p,i)=>i&&p.due<=schedule[i-1].due)
        ||schedule.reduce((n,p)=>n+p.amount,0)!==t.amount||schedule.reduce((n,p)=>n+p.capital,0)!==principal
        ||schedule.reduce((n,p)=>n+p.creditRelease,0)!==(limitBasis==='principal'?principal:t.amount))throw Error('Cronograma de financiación inválido');
}

export function preparePurchase(s,t){validateFinancing(t);let c=s.cards.find(c=>c.id===t.cardId);if(!c)throw Error('Tarjeta no encontrada');let cy=cycle(c,t.date);return {...t,type:'expense',cardAction:'purchase',affectsBalance:false,cardCycle:cy.cycle,cardDueDate:cy.due,cardClosingDate:cy.closing};}
export function purchaseWarnings(s,t){let c=s.cards.find(c=>c.id===t.cardId),l=cardLedger(s,c),w=[];if(c.currentDebt==null||c.status==='settlement_paid_residual_pending'||l.oldDebt>0||c.commercialStatus!=='active'||!c.graceConditionsVerified)w.push('Verificá saldo residual, estado y condiciones para evitar intereses antes de usar esta tarjeta.');if(t.amount>l.available||(c.reportedAvailable==null||t.amount>c.reportedAvailable))w.push('Crédito disponible insuficiente o no confirmado.');return w;}
export function promotionQuote(p,amount,date,category,s=null){let recorded=s&&p?live(s).filter(t=>t.promotionId===p.id&&t.cardAction==='purchase'&&t.date.slice(0,7)===date.slice(0,7)).reduce((n,t)=>n+(t.discountAmount||0)+(t.expectedRefund||0),0):0;let valid=p&&p.status==='active'&&(!p.startDate||date>=p.startDate)&&(!p.endDate||date<=p.endDate)&&(!p.category||p.category===category)&&(!p.days?.length||p.days.includes(new Date(date+'T12:00:00Z').getUTCDay()))&&amount>=(p.minimumPurchase||0);let benefit=valid?Math.max(0,Math.min(Math.floor(amount*p.percent/100),p.perPurchaseCap??Infinity,p.monthlyCap==null?Infinity:Math.max(0,p.monthlyCap-(p.accumulatedMonth===date.slice(0,7)?p.accumulatedBenefit||0:0)-recorded))):0;return {benefit,charge:p?.type==='discount'?amount-benefit:amount,final:amount-benefit,valid:!!valid}}
export function paymentsSinceStatement(s, card, statement) {
    if (!statement) return 0;
    const payments = live(s).filter(t => t.cardAction === 'payment' && t.cardId === card.id
        && (t.obligationId === card.id || t.parentObligationId === card.id
            || t.obligationId === `card-cycle:${card.id}:${statement.cycle}`));
    return payments.filter(t => Array.isArray(statement.existingPaymentIds)
        ? !statement.existingPaymentIds.includes(t.id)
        : t.date > statement.confirmedAt).reduce((sum,t)=>sum+t.amount,0);
}

export function statementRemaining(s, card, statement) {
    return statement?.requiredPayment == null ? null
        : Math.max(0,statement.requiredPayment-paymentsSinceStatement(s,card,statement));
}

export function minimumStatus(s, card, statement) {
    if (statement?.minimumCoveredAtOpening) return {label:'Cubierto antes de la apertura',amount:0};
    if (cardLedger(s,card).debt === 0) return {label:'Sin deuda pendiente',amount:0};
    if (statement?.minimumPayment == null) return {label:'Solo referencia histórica',amount:null};
    const rest = Math.max(0,statement.minimumPayment-paymentsSinceStatement(s,card,statement));
    const reconcile = rest > cardLedger(s,card).debt;
    return {label:reconcile?'Extracto por conciliar':rest?'Pendiente de cubrir':'Mínimo cubierto',amount:rest,reconcile};
}
export function verifiedCyclePayment(s, obligation) {
    const card = s.cards.find(c => c.id === obligation.cardId);
    const month = obligation.id.split(':').at(-1);
    const statement = card?.statements?.find(st => st.cycle === month);
    return card?.currentDebt != null && cardLedger(s, card).oldDebt === 0
        && statementRemaining(s, card, statement) === obligation.remaining;
}

export function alerts(s,date){let arr=[];for(let c of s.cards){let l=cardLedger(s,c);if(c.currentDebt==null)arr.push(c.name+': saldo residual y crédito real por verificar.');for(let st of (c.statements||[])){let known=l.buckets.filter(b=>b.cycle===st.cycle||b.opening).reduce((n,b)=>n+b.amount,0);let required=statementRemaining(s,c,st);if(required!=null&&required!==known)arr.push(c.name+': extracto no conciliado; diferencia de '+Math.abs(required-known).toLocaleString('es-PY')+' ₲.')}if(c.closingDay&&c.dueDay){for(let m of [date.slice(0,7),next(date.slice(0,7))]){let closing=md(m,c.closingDay),delta=Math.round((Date.parse(closing)-Date.parse(date))/86400000);if((s.settings.cardClosingAlerts||[7,0]).includes(delta))arr.push(c.name+': cierre '+closing+'. Verificá el extracto y el importe para evitar financiación.')}}for(let o of cardObligations(s).filter(o=>o.cardId===c.id)){let days=Math.round((Date.parse(o.dueDate)-Date.parse(date))/86400000);if(days<0||(s.settings.cardDueAlerts||[7,3,1,0]).includes(days))arr.push(c.name+': '+o.remaining.toLocaleString('es-PY')+' ₲ pendientes; vencimiento '+o.dueDate+'. Confirmá el importe exigido, no solo el mínimo.')}let st=c.nextDueDate;if(l.oldDebt&&st){let days=Math.round((Date.parse(st)-Date.parse(date))/86400000);if(days<0||(s.settings.cardDueAlerts||[7,3,1,0]).includes(days))arr.push(c.name+': saldo anterior pendiente; verificar extracto y liquidación.')}}return arr}
export function validateCards(s){s.promotions??=[];if(!Array.isArray(s.promotions))throw Error('Promociones inválidas');let ids=new Set();for(let p of s.promotions){if(!p.id||ids.has(p.id)||!s.cards.some(c=>c.id===p.cardId)||!['discount','rebate'].includes(p.type)||!Number.isFinite(p.percent)||p.percent<0||p.percent>100)throw Error('Promoción inválida');ids.add(p.id);for(let k of ['perPurchaseCap','monthlyCap','accumulatedBenefit','minimumPurchase'])if(p[k]!=null&&!int(p[k]))throw Error('Tope inválido')}for(let c of s.cards){if(['creditLimit','currentDebt','reportedAvailable','pendingUnrecordedAmount','minimumPayment'].some(k=>c[k]!=null&&!int(c[k])))throw Error('Saldo o límite de tarjeta inválido');for(let k of ['closingDay','dueDay'])if(c[k]!=null&&(!Number.isInteger(c[k])||c[k]<1||c[k]>31))throw Error('Día de tarjeta inválido');}for(let t of s.transactions.filter(t=>t.cardAction&&!t.historical)){validateFinancing(t);if(!s.cards.some(c=>c.id===t.cardId))throw Error('Tarjeta de movimiento inexistente');if(t.cardAction==='purchase'&&(!t.cardCycle||!t.cardDueDate))throw Error('Compra sin ciclo');}return s}

export function purchaseDependencies(s,purchases){
    const targets=new Map(purchases.map(p=>[p.id,p]));
    const dependencies=new Map();
    for(const t of live(s)){
        if(targets.has(t.purchaseId)&&t.id!==t.purchaseId)dependencies.set(t.id,{movement:t,review:false});
    }
    for(const card of s.cards.filter(c=>purchases.some(p=>p.cardId===c.id))){
        cardLedger(s,card,(movement,bucket)=>{
            const purchase=targets.get(bucket.id);
            if(!purchase||dependencies.has(movement.id))return;
            const cyclePayment=movement.obligationId==='card-cycle:'+card.id+':'+bucket.cycle;
            dependencies.set(movement.id,{movement,review:!cyclePayment||movement.date<purchase.date});
        });
    }
    return [...dependencies.values()];
}
