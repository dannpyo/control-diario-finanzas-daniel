import * as E from './engine.mjs';
import {budgetType,dailyPlan,dailyPostings,isDaily,jointBudgetBalance} from './budget-policy.mjs';

const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
const sum=rows=>rows.reduce((n,t)=>n+t.amount,0);

export function spendingPosition(book,date){
    const month=date.slice(0,7), monthEnd=E.monthDate(month,31);
    const weekday=(new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
    const monday=E.addDays(date,-weekday), sunday=E.addDays(monday,6);
    const next=E.incomes(book,E.addDays(date,1),E.addDays(date,366))[0];
    const horizon=next?E.addDays(next.date,-1):E.addDays(date,29);
    const joint=dailyPlan(book,date);
    const budgetHorizon=joint?.endMode==='month'?monthEnd:horizon;
    const end=monthEnd<budgetHorizon?monthEnd:budgetHorizon;
    const remainingDays=days(date,end)+1;
    const weekEnd=sunday<end?sunday:end;
    const weekDays=days(date,weekEnd)+1;
    const current=E.overview(book,date,{horizon});
    const included=current.budgets.filter(b=>isDaily(b)&&(!Array.isArray(joint?.budgetIds)||joint.budgetIds.includes(b.id)));
    const excluded=current.budgets.filter(b=>!included.includes(b));
    const activity=dailyPostings(book,current.budgets,date,joint);
    const priorMonthEnd=E.addDays(month+'-01',-1);
    const previousWeek=monday.slice(0,7)===month?[]:dailyPostings(book,E.budgetView(book,priorMonthEnd),priorMonthEnd,dailyPlan(book,priorMonthEnd))
        .filter(t=>t.date>=monday);
    const dailyProtected=current.dailyBudgetReserve;
    const liquidity=current.raw+dailyProtected;
    const totals=jointBudgetBalance(book,current.budgets,date,joint);
    const rules=included.map(b=>{
        const committed=current.essentials.filter(o=>o.budgetId===b.id&&o.dueDate?.slice(0,7)===month).reduce((n,o)=>n+o.remaining,0);
        const spent=E.spent(book,b);
        // The per-category breakdown is informational when a joint plan exists.
        return {id:b.id,name:b.name,idealLimit:b.idealAmount,maxLimit:b.maxAmount,spent,review:!!b.baselineReview,
            ideal:b.idealAmount-spent-committed,max:b.maxAmount-spent-committed};
    });
    const budgetIdeal=totals?.ideal??rules.reduce((n,r)=>n+r.ideal,0);
    const budgetMax=totals?.max??rules.reduce((n,r)=>n+r.max,0);
    const review=!!totals?.review||(!joint&&rules.some(r=>r.review));
    const excesses=rules.filter(r=>!r.review&&(r.ideal<0||r.max<0)).map(r=>({name:r.name,ideal:Math.max(0,-r.ideal),max:Math.max(0,-r.max)}));
    const share=(remaining,n)=>{
        const available=Math.min(remaining,liquidity);
        return available<0?available:Math.floor(available/remainingDays)*n;
    };
    function indicator(n,spent){
        const ideal=share(budgetIdeal,n),max=share(budgetMax,n);
        const noPlan=!joint&&!rules.length;
        const status=review?'Planificación pendiente de revisión':noPlan?'Sin presupuesto activo':liquidity<0?'Liquidez insuficiente':
            max<0?'Máximo excedido':ideal<0?'Entre ideal y máximo':'Dentro del ideal';
        return {amount:review||noPlan?null:max,ideal:review||noPlan?null:ideal,max:review||noPlan?null:max,spent,status,
            tone:review||noPlan?'warn':max<0?'bad':ideal<0?'warn':'ok'};
    }
    return {today:indicator(1,sum(activity.filter(t=>t.date===date))),
        week:indicator(weekDays,sum(activity.concat(previousWeek).filter(t=>t.date>=monday))),
        date,monday,weekEnd,liquidity,budgetIdeal,budgetMax,joint,totals,review,excesses,rules,
        excluded:excluded.map(b=>({name:b.name,type:budgetType(b),ideal:b.idealAmount,max:b.maxAmount,spent:E.spent(book,b)})),
        remainingDays,weekDays,next:next?.date,fallback:!next,through:end,protected:current.balance-liquidity,
        commitments:current.commitments,cardReserve:current.cardReserve,otherBudgets:current.budgetReserve-dailyProtected,
        virtual:current.virtual,buffer:book.settings.safetyBuffer||0,nonCommitted:current.raw,plannedDebts:current.plannedDebts};
}
