import * as E from './engine.mjs';
import {budgetType,dailyPlan,dailyPostings,isDaily,jointBudgetBalance} from './budget-policy.mjs';

const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
const sum=rows=>rows.reduce((n,t)=>n+t.amount,0);

export function spendingPosition(book,date){
    // Future-dated postings in an imported book are not cash or settled debt today.
    if(book.transactions.some(t=>t.date>date))book={...book,transactions:book.transactions.filter(t=>!t.date||t.date<=date)};

    const month=date.slice(0,7), monthEnd=E.monthDate(month,31);
    const weekday=(new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
    const monday=E.addDays(date,-weekday), sunday=E.addDays(monday,6);
    const next=E.incomes(book,date,E.addDays(date,366))[0];
    const horizon=next?(next.date===date?date:E.addDays(next.date,-1)):E.addDays(date,29);
    const joint=dailyPlan(book,date);
    const budgetHorizon=joint?.endMode==='month'?monthEnd:horizon;
    const replan=E.dailyReplanPosition(book,date);
    const end=replan?(replan.plan.through<horizon?replan.plan.through:horizon):(monthEnd<budgetHorizon?monthEnd:budgetHorizon);
    const remainingDays=days(date,end)+1;
    const weekEnd=sunday<end?sunday:end;
    const weekDays=days(date,weekEnd)+1;
    const current=E.overview(book,date,{horizon,replan});
    const included=current.budgets.filter(b=>isDaily(b)&&(!Array.isArray(joint?.budgetIds)||joint.budgetIds.includes(b.id)));
    const excluded=current.budgets.filter(b=>!included.includes(b));
    const activity=dailyPostings(book,current.budgets,date,joint);
    const priorMonthEnd=E.addDays(month+'-01',-1);
    const previousWeek=monday.slice(0,7)===month?[]:dailyPostings(book,E.budgetView(book,priorMonthEnd),priorMonthEnd,dailyPlan(book,priorMonthEnd))
        .filter(t=>t.date>=monday);
    const dailyProtected=current.dailyBudgetReserve;
    const liquidity=current.raw+dailyProtected;
    const totals=jointBudgetBalance(book,current.budgets,date,joint);
    const breakdown=b=>{
        const committed=current.essentials.filter(o=>o.budgetId===b.id&&o.dueDate?.slice(0,7)===month).reduce((n,o)=>n+o.remaining,0);
        const spent=E.spent(book,b);
        const originalIdeal=b.remainingPlanAsOf?b.monthlyAmount??b.idealAmount:b.idealAmount;
        const originalMax=b.remainingPlanAsOf?b.monthlyMax??b.maxAmount:b.maxAmount;
        return {id:b.id,name:b.name,idealLimit:b.idealAmount,maxLimit:b.maxAmount,spent,review:!!b.baselineReview,
            ideal:b.idealAmount-spent-committed,max:b.maxAmount-spent-committed,
            originalIdeal:originalIdeal-spent,originalMax:originalMax-spent};
    };
    const rules=included.map(breakdown);
    const original={
        ideal:joint&&!joint.remaining?totals.ideal:rules.reduce((sum,r)=>sum+r.originalIdeal,0),
        max:joint&&!joint.remaining?totals.max:rules.reduce((sum,r)=>sum+r.originalMax,0)
    };
    const initialIdeal=totals?.ideal??rules.reduce((n,r)=>n+r.ideal,0);
    const initialMax=totals?.max??rules.reduce((n,r)=>n+r.max,0);
    const budgetIdeal=replan?.ideal??initialIdeal;
    const budgetMax=replan?.max??initialMax;
    const review=!replan&&(!!totals?.review||(!joint&&rules.some(r=>r.review)));
    const excesses=[...rules,...excluded.map(breakdown)].filter(r=>!r.review&&(r.originalIdeal<0||r.originalMax<0))
        .map(r=>({name:r.name,ideal:Math.max(0,-r.originalIdeal),max:Math.max(0,-r.originalMax)}));
    const dailyEssential=book.settings.essentialDaily??0;
    const essentialDays=days(date,horizon)+1;
    const need=dailyEssential*essentialDays;
    const cashAvailable=Math.max(0,liquidity);
    const authorized=Math.max(0,Math.min(budgetMax,liquidity));
    const essential={daily:dailyEssential,need,days:essentialDays,available:review?0:Math.min(dailyEssential,Math.floor(authorized/Math.max(remainingDays,essentialDays))),
        liquidityShortfall:Math.max(0,need-cashAvailable),
        budgetShortfall:review?0:Math.max(0,Math.min(need,cashAvailable)-authorized)};
    const share=(remaining,n)=>{
        const available=Math.min(remaining,liquidity);
        return available<0?available:Math.floor(available/remainingDays)*n;
    };
    function indicator(n,spent){
        const ideal=share(budgetIdeal,n),max=share(budgetMax,n);
        const noPlan=!replan&&!joint&&!rules.length;
        const status=review?'Planificación pendiente de revisión':noPlan?'Sin presupuesto activo':liquidity<0?'Liquidez insuficiente':
            max<0?'Máximo excedido':ideal<0?'Entre ideal y máximo':'Dentro del ideal';
        return {amount:review||noPlan?null:Math.max(0,max),ideal:review||noPlan?null:Math.max(0,ideal),
            max:review||noPlan?null:Math.max(0,max),rawIdeal:ideal,rawMax:max,spent,status,
            tone:review||noPlan?'warn':max<0?'bad':ideal<0?'warn':'ok'};
    }
    return {today:indicator(1,sum(activity.filter(t=>t.date===date))),
        week:indicator(weekDays,sum(activity.concat(previousWeek).filter(t=>t.date>=monday))),
        date,monday,weekEnd,liquidity,budgetIdeal,budgetMax,joint,totals,review,excesses,rules,original,replan,essential,
        canReplan:!review&&liquidity>0&&(original.ideal<0||original.max<0||budgetIdeal<0||budgetMax<0),
        liquidityHorizon:horizon,nextIncome:next,upcomingObligations:current.essentials,openingCommitments:current.openingEarly,
        excluded:excluded.map(b=>({name:b.name,type:budgetType(b),ideal:b.idealAmount,max:b.maxAmount,spent:E.spent(book,b)})),
        remainingDays,weekDays,next:next?.date,fallback:!next,through:end,protected:current.balance-liquidity,
        commitments:current.commitments,cardReserve:current.cardReserve,otherBudgets:current.budgetReserve-dailyProtected,
        virtual:current.virtual,buffer:book.settings.safetyBuffer||0,nonCommitted:current.raw,plannedDebts:current.plannedDebts};
}


export function prepareDailyReplan(book,date,{ideal,max}){
    const current=spendingPosition(book,date);
    if(!current.canReplan)throw Error('La replanificación requiere un presupuesto excedido y liquidez disponible');
    if(![ideal,max].every(n=>Number.isSafeInteger(n)&&n>=0)||max<ideal||max>current.liquidity)
        throw Error('El máximo debe cubrir el ideal y respetar la liquidez real');
    const next=structuredClone(book), planning=(next.planning??={});
    if(current.replan){
        const prior=planning.dailyReplans.find(p=>p.id===current.replan.plan.id);
        prior.closed={date,idealExcess:Math.max(0,-current.replan.ideal),maxExcess:Math.max(0,-current.replan.max)};
    }
    const upcoming=current.nextIncome;
    const baseline=dailyPostings(book,E.budgetView(book,date),date,dailyPlan(book,date))
        .filter(t=>t.date===date).map(t=>({id:t.id,amount:t.amount}));
    (planning.dailyReplans??=[]).push({
        id:E.uid(),asOf:date,through:current.liquidityHorizon,ideal,max,createdAt:new Date().toISOString(),
        incomeId:upcoming?.id??null,incomeAliases:upcoming?.aliases??[],incomeReceipts:upcoming?.receiptIds??[],
        baselineMovements:baseline,original:{month:date.slice(0,7),idealExcess:Math.max(0,-current.original.ideal),
            maxExcess:Math.max(0,-current.original.max)}
    });
    return E.validate(next);
}
