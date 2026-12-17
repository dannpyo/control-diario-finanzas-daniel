import * as E from './engine.mjs';

const money=value=>Number.isSafeInteger(value)&&value>=0;
const modes=['cash','transfer','single','installments','mixed'];
const isDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&E.addDays(value,0)===value;

export function quoteGoalPurchase(book,input){
    const goal=book.goals.find(g=>g.id===input.goalId);
    const milestone=goal?.paymentPlan?.find(m=>m.id===input.milestoneId);
    const {mode,cashPrice,date,accountId}=input;
    const downMethod=input.downMethod==='cash'?'cash':'transfer';
    if(!goal||input.milestoneId&&!milestone||['completed','archived','paused','cancelled'].includes(goal.status))throw Error('Seleccioná un objetivo o hito activo');
    if(!modes.includes(mode)||!isDate(date)||date<book.metadata.cutoffDate||!money(cashPrice)||!cashPrice)throw Error('Revisá la modalidad, el precio y la fecha de compra');
    if(!book.accounts.some(a=>a.id===accountId&&!a.archived))throw Error('Seleccioná una cuenta activa');

    const onCard=!['cash','transfer'].includes(mode);
    if(onCard&&mode!=='mixed'&&input.down>0)throw Error('Una entrega inicial requiere la modalidad Entrega y saldo en cuotas');
    const down=onCard?(mode==='mixed'?input.down:0):cashPrice;
    const total=onCard?(input.total??cashPrice):cashPrice;
    const principal=onCard?(input.principal??cashPrice-down):0;
    const fees=onCard?(input.fees??0):0;
    const rate=onCard?input.rate??null:null;
    const count=onCard?(mode==='single'?1:input.count):0;
    const dueAmount=total-down, financeCost=total-cashPrice;
    if(![down,total,principal,fees].every(money)||down>=cashPrice&&onCard||mode==='mixed'&&!down
        ||total<cashPrice||principal!==cashPrice-down||fees>financeCost
        ||rate!=null&&(!Number.isFinite(rate)||rate<0)||input.interestFree&&financeCost!==fees)
        throw Error('Verificá los importes. El capital debe ser igual al precio al contado menos la entrega');
    const card=onCard?book.cards.find(c=>c.id===input.cardId):null;
    if(onCard&&!card)throw Error('Seleccioná una tarjeta de crédito');
    const warnings=[];
    let schedule=[],creditBefore=null,creditAfter=null,limitCharge=0;
    const limitBasis=input.limitBasis==='principal'?'principal':'total';
    if(card){
        const cycle=E.cycle(card,date), firstDue=input.firstDue||cycle.due;
        if(!Number.isInteger(count)||count<1||count>120||!isDate(firstDue)||firstDue<date||dueAmount<count)
            throw Error('Revisá el primer vencimiento y la cantidad de cuotas (1 a 120)');
        const monthly=input.monthly??Math.floor(dueAmount/count);
        if(!money(monthly)||!monthly)throw Error('Importe mensual inválido');
        const tail=dueAmount-monthly*(count-1);
        if(!money(tail)||tail<1)throw Error('La cuota mensual no deja un importe válido para la última cuota');
        limitCharge=limitBasis==='principal'?principal:dueAmount;
        let dueMonth=firstDue.slice(0,7);
        // Bank cycle identifiers represent the closing month, even when the due date falls in the next month.
        let closingMonth=card.dueDay<=card.closingDay?E.addDays(dueMonth+'-01',-1).slice(0,7):dueMonth;
        let paid=0;
        schedule=Array.from({length:count},(_,index)=>{
            const amount=index===count-1?tail:monthly;
            const creditRelease=share(limitCharge,paid+amount,dueAmount)-share(limitCharge,paid,dueAmount);
            const capital=share(principal,paid+amount,dueAmount)-share(principal,paid,dueAmount);
            const part={amount,creditRelease,capital,due:E.monthDate(dueMonth,+firstDue.slice(8)),cycle:closingMonth};
            dueMonth=E.nextMonth(dueMonth);closingMonth=E.nextMonth(closingMonth);paid+=amount;
            return part;
        });
        creditBefore=E.cardLedger(book,card).available;
        creditAfter=Math.max(0,creditBefore-limitCharge);
        if(limitCharge>creditBefore)warnings.push('El importe comprometido excede la línea de crédito disponible');
        if(card.reportedAvailable==null||limitCharge>card.reportedAvailable)warnings.push('Verificá el crédito informado por el banco');
        if(card.commercialStatus!=='active'||card.paymentRestriction?.active||!card.graceConditionsVerified)warnings.push('Confirmá las condiciones comerciales de la tarjeta');
    }
    const accountBalance=E.accountBalance(book,accountId);
    const protectedHere=book.reserves.filter(r=>!r.released&&r.accountId===accountId&&![goal.id,goal.obligationId,milestone?.id].includes(r.targetId))
        .reduce((n,r)=>n+E.effectiveReserve(book,r),0);
    if(down>accountBalance)warnings.push('La cuenta no cubre la entrega inicial');
    else if(down&&accountBalance-down<protectedHere)warnings.push('La entrega usa saldo asignado a otras reservas de la cuenta');
    const financing=card?{version:1,mode,cashPrice,total,down,downMethod,principal,fees,rate,interestFree:!!input.interestFree,limitBasis,
        firstDue:schedule[0].due,monthly:schedule[0].amount,financeCost,accountId,schedule}:null;
    return {goal,milestone,mode,date,accountId,cashPrice,total,down,downMethod,principal,financeCost,card,financing,schedule,creditBefore,creditAfter,limitCharge,warnings};
}

export function share(total,paid,amount){
    return Number(BigInt(total)*BigInt(paid)/BigInt(amount));
}

export function buildGoalPurchase(book,quote,{preview=false}={}){
    const {goal,milestone,date,down,card,total,accountId,mode,downMethod,financing,principal,limitCharge}=quote;
    const old=book.transactions.filter(t=>!t.voided&&t.type==='expense'&&t.goalId===goal.id);
    const scope=milestone?old.filter(t=>t.milestoneId===milestone.id):old;
    const covered=tx=>tx.reduce((n,t)=>n+(t.merchantPaid??(t.cardAction==='payment'?0:t.amount)),0);
    const bound=milestone?.amount, goalTotal=goal.agreedTotal??goal.amount;
    // A financing premium does not consume the merchant budget.
    const linked=book.obligations.find(o=>o.id===goal.obligationId);
    if(!preview&&(bound!=null&&covered(scope)+quote.cashPrice>bound||goalTotal!=null&&covered(old)+quote.cashPrice>goalTotal
        ||linked&&E.paid(book,linked.id)+quote.cashPrice>linked.amount))
        throw Error('El precio al contado supera el importe pendiente del objetivo o hito');
    if(!preview&&(date>E.today()||card&&limitCharge>quote.creditBefore))throw Error('Verificá la fecha efectiva y el crédito antes de registrar');
    const next=structuredClone(book),batch=E.uid();
    const draft={type:'expense',date,accountId,goalId:goal.id,milestoneId:milestone?.id??null,goalObligationId:goal.obligationId||null,
        description:milestone?goal.name+' · '+milestone.name:goal.name,goalPurchaseId:batch};
    if(down){
        const first={...draft,id:batch,amount:down,merchantPaid:down,paymentMethod:card?downMethod:mode};
        if(preview&&down>E.accountBalance(book,accountId))next.transactions.push(first);
        else E.addMovement(next,first);
    }
    if(card)E.addMovement(next,{...draft,id:down?batch+':credit':batch,cardId:card.id,cardAction:'purchase',amount:total-down,
        merchantPaid:principal,financing});
    return next;
}

export function simulateGoalPurchase(book,quote,today){
    const next=buildGoalPurchase(book,quote,{preview:true});
    if(quote.date>today&&quote.down){
        const down=next.transactions.find(t=>t.goalPurchaseId===t.id&&t.goalId===quote.goal.id&&t.date===quote.date&&t.cardAction!=='purchase'
            &&!book.transactions.some(x=>x.id===t.id));
        down.affectsBalance=false;
        next.obligations.push({id:'simulated-delivery',amount:quote.down,dueDate:quote.date,essential:true,
            goalId:quote.goal.id,milestoneId:quote.milestone?.id});
    }
    const last=quote.schedule.at(-1)?.due||quote.date;
    const closingDay=E.monthDate(last.slice(0,7),31);
    const span=Math.max(90,Math.round((Date.parse(closingDay)-Date.parse(today))/86400000));
    const series=E.forecast(next,today,span),baseline=E.forecast(book,today,span);
    const months=new Map();
    for(const [index,p] of series.entries()){
        const month=p.date.slice(0,7), row=months.get(month)||{month,income:0,outgoing:0,minimum:Infinity};
        row.income+=p.plus;row.outgoing+=p.minus;row.closing=p.cash;row.minimum=Math.min(row.minimum,p.cash);
        row.baseline=baseline[index].cash;
        months.set(month,row);
    }
    const lowest=rows=>rows.reduce((lowest,row)=>!lowest||row.cash<lowest.cash?row:lowest,null);
    const minimum=lowest(series), first90=lowest(series.slice(0,90));
    const afterFirst=quote.schedule.length?lowest(series.filter(day=>day.date>=quote.schedule[0].due)):null;
    const before=E.overview(book,today), after=E.overview(next,today);
    const warnings=[...quote.warnings];
    if(after.raw<0||after.raw<before.raw&&before.safe<quote.down)warnings.push('La compra presiona las asignaciones de ahorro, objetivos u otros fondos protegidos');
    if(minimum.cash<0)warnings.push('La proyección tiene un déficit con las obligaciones y reservas existentes');
    return {...quote,monthly:[...months.values()],minimum,first90,afterFirst,liquidity:after.balance,free:after.raw,changeFree:after.raw-before.raw,warnings};
}
