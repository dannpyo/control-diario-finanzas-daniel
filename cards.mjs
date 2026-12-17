// Pure card ledger; no network or real account details.
const live=s=>s.transactions.filter(t=>!t.historical&&!t.voided);
const int=n=>Number.isSafeInteger(n)&&n>=0;
const next=m=>{let [y,k]=m.split('-').map(Number);return new Date(Date.UTC(y,k,1)).toISOString().slice(0,7)};
const md=(m,d)=>{let [y,k]=m.split('-').map(Number);return m+'-'+String(Math.min(d,new Date(Date.UTC(y,k,0)).getUTCDate())).padStart(2,'0')};
export function cycle(c,date){if(!c.closingDay||!c.dueDay)throw Error('Confirmá días de cierre y vencimiento primero');let m=date.slice(0,7);if(date>md(m,c.closingDay))m=next(m);let closing=md(m,c.closingDay),due=md(c.dueDay<=c.closingDay?next(m):m,c.dueDay);let st=(c.statements||[]).find(x=>x.cycle===m);return {cycle:m,closing,due:st?.dueDate||due,estimated:!st?.dueDate}}
export function cardLedger(s,c){let buckets=[],credit=0;const opening=s.obligations.find(o=>o.id===c.id);const openingAmount=c.currentDebt??opening?.amount??0; if(openingAmount>0)buckets.push({id:c.id,amount:openingAmount,opening:true,due:opening?.dueDate||c.nextDueDate||null});
function reduce(amount,preferred,only=false){let order=[...buckets].sort((a,b)=>Number(b.id===preferred)-Number(a.id===preferred));for(let b of order){if(only&&b.id!==preferred)continue;let n=Math.min(amount,b.amount);b.amount-=n;amount-=n}return amount}
for(let t of live(s)){if(t.cardId!==c.id&&!(t.type==='expense'&&(t.obligationId===c.id||t.parentObligationId===c.id)))continue;
if(t.cardAction==='purchase'||t.cardAction==='ledger_adjustment'){let a=t.amount,used=Math.min(credit,a);credit-=used;buckets.push({id:t.id,amount:a-used,cycle:t.cardCycle,due:t.cardDueDate,closing:t.cardClosingDate,purchase:t});}
else if(t.cardAction==='refund'&&t.refundDestination==='card'){let rest=reduce(t.amount,t.purchaseId);credit+=rest;}
else if(t.cardAction==='payment'||t.type==='expense'&&!t.cardAction){let target=t.obligationId; if(target?.startsWith('card-cycle:')){let m=target.split(':').at(-1);let rest=t.amount;for(let b of buckets.filter(x=>x.cycle===m)){let a=Math.min(rest,b.amount);b.amount-=a;rest-=a}credit+=rest;}else if(target===c.id||t.parentObligationId===c.id)credit+=reduce(t.amount,c.id,true);else credit+=reduce(t.amount,null);}}
return {buckets,credit,debt:buckets.reduce((a,b)=>a+b.amount,0),newDebt:buckets.filter(b=>!b.opening).reduce((a,b)=>a+b.amount,0),oldDebt:buckets.filter(b=>b.opening).reduce((a,b)=>a+b.amount,0),available:Math.max(0,(c.creditLimit||0)-buckets.reduce((a,b)=>a+b.amount,0)-(c.pendingUnrecordedAmount||0))};}
export function cardObligations(s){let arr=[];for(let c of s.cards){let l=cardLedger(s,c),groups=new Map();for(let b of l.buckets.filter(x=>!x.opening&&x.amount)){let key=b.cycle;let g=groups.get(key)||{amount:0,due:b.due,closing:b.closing};g.amount+=b.amount;groups.set(key,g)}for(let [m,g] of groups){let st=(c.statements||[]).find(x=>x.cycle===m);arr.push({id:`card-cycle:${c.id}:${m}`,sourceId:c.id,cardId:c.id,name:c.name+' · consumos '+m,amount:g.amount,remaining:g.amount,dueDate:st?.dueDate||g.due,kind:'card_cycle',essential:true,status:'pending',verificationStatus:st?'statement_reviewed':'estimated',closing:g.closing})}}return arr}
export function cardMetrics(s){let cards=s.cards.map(c=>({...c,...cardLedger(s,c)}));return {cards,newDebt:cards.reduce((n,c)=>n+c.newDebt,0),oldDebt:cards.reduce((n,c)=>n+c.oldDebt,0),limit:cards.reduce((n,c)=>n+(c.creditLimit||0),0),available:cards.reduce((n,c)=>n+c.available,0),unknown:cards.filter(c=>c.currentDebt==null).length}}
export function preparePurchase(s,t){let c=s.cards.find(c=>c.id===t.cardId);if(!c)throw Error('Tarjeta no encontrada');let cy=cycle(c,t.date);return {...t,type:'expense',cardAction:'purchase',affectsBalance:false,cardCycle:cy.cycle,cardDueDate:cy.due,cardClosingDate:cy.closing};}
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
export function validateCards(s){s.promotions??=[];if(!Array.isArray(s.promotions))throw Error('Promociones inválidas');let ids=new Set();for(let p of s.promotions){if(!p.id||ids.has(p.id)||!s.cards.some(c=>c.id===p.cardId)||!['discount','rebate'].includes(p.type)||!Number.isFinite(p.percent)||p.percent<0||p.percent>100)throw Error('Promoción inválida');ids.add(p.id);for(let k of ['perPurchaseCap','monthlyCap','accumulatedBenefit','minimumPurchase'])if(p[k]!=null&&!int(p[k]))throw Error('Tope inválido')}for(let c of s.cards){if(['creditLimit','currentDebt','reportedAvailable','pendingUnrecordedAmount','minimumPayment'].some(k=>c[k]!=null&&!int(c[k])))throw Error('Saldo o límite de tarjeta inválido');for(let k of ['closingDay','dueDay'])if(c[k]!=null&&(!Number.isInteger(c[k])||c[k]<1||c[k]>31))throw Error('Día de tarjeta inválido');}for(let t of s.transactions.filter(t=>t.cardAction&&!t.historical)){if(!s.cards.some(c=>c.id===t.cardId))throw Error('Tarjeta de movimiento inexistente');if(t.cardAction==='purchase'&&(!t.cardCycle||!t.cardDueDate))throw Error('Compra sin ciclo');}return s}
