import * as E from './engine.mjs';
import {budgetKey,budgetTransaction,budgetType,dailyPlan,isDaily,everydayExpense,namedSpecialBudget} from './budget-policy.mjs';

const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
const sum=rows=>rows.reduce((n,t)=>n+t.amount,0);

export function spendingPosition(book,date){
    const month=date.slice(0,7), first=month+'-01', monthEnd=E.monthDate(month,31);
    const weekday=(new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
    const monday=E.addDays(date,-weekday), sunday=E.addDays(monday,6);
    const next=E.incomes(book,E.addDays(date,1),E.addDays(date,366))[0];
    const horizon=next?E.addDays(next.date,-1):E.addDays(date,29);
    const joint=dailyPlan(book,date);
    const budgetHorizon=joint?.endMode==='month'?monthEnd:horizon;
    const end=monthEnd<budgetHorizon?monthEnd:budgetHorizon;
    const remainingDays=days(date,end)+1;
    const weekEnd=sunday<end?sunday:end;
    const weekStart=[monday,first,joint?.asOf||first].sort().at(-1);
    const weekRemainingDays=days(date,weekEnd)+1, elapsedWeekDays=days(weekStart,date);
    const current=E.overview(book,date,{horizon});
    const included=current.budgets.filter(isDaily);
    const excluded=current.budgets.filter(b=>!isDaily(b));
    const knownExcluded=t=>excluded.some(b=>b.id===t.budgetId||(!t.budgetId&&t.category
        &&budgetKey(b.category||b.name)===budgetKey(t.category)));
    const activity=book.transactions.filter(t=>t.date>=(monday<first?monday:first)&&t.date<=date&&everydayExpense(t)
        &&(t.date<first?E.budgetView(book,t.date).some(b=>isDaily(b)&&budgetTransaction(book,b,t)):
            !knownExcluded(t)&&(!namedSpecialBudget(t.category)||included.some(b=>budgetTransaction(book,b,t)))&&(!t.budgetId||included.some(b=>budgetTransaction(book,b,t))||!book.budgets.some(b=>b.id===t.budgetId))));
    const exp=activity.filter(t=>t.date>=first);
    const assigned=new Set();
    const rules=included.map(b=>{
        const matches=exp.filter(t=>!assigned.has(t.id)&&budgetTransaction(book,b,t));
        for(const t of matches)assigned.add(t.id);
        const spent=E.spent(book,b);
        const committed=current.essentials.filter(o=>o.budgetId===b.id&&o.dueDate?.slice(0,7)===month).reduce((n,o)=>n+o.remaining,0);
        return {id:b.id,name:b.name,idealLimit:b.idealAmount,maxLimit:b.maxAmount,spent,committed,
            ideal:b.idealAmount-spent-committed,max:b.maxAmount-spent-committed,
            today:sum(matches.filter(t=>t.date===date)),week:sum(matches.filter(t=>t.date>=weekStart))};
    });
    const unassigned=exp.filter(t=>!assigned.has(t.id));
    const unassignedTotal=sum(unassigned);
    const dailyProtected=current.dailyBudgetReserve;
    const liquidity=current.raw+dailyProtected;
    const used=rules.reduce((n,r)=>n+r.spent+r.committed,0)+unassignedTotal;
    const jointLimit=key=>joint?(joint[key]+(joint.remaining?joint.spentAtPlan||0:0))-used:Infinity;
    const total=key=>Math.min(jointLimit(key),rules.reduce((n,r)=>n+r[key],0)-unassignedTotal);
    const budgetIdeal=total('ideal'),budgetMax=total('max');
    const carry=(key,bucket,numerator,denominator,outside)=>{
        const ratio=numerator/denominator;
        const spent=rules.reduce((n,r)=>n+r[bucket],0)+outside;
        const byCategory=rules.reduce((n,r)=>n+Math.max(0,Math.floor(Math.max(0,r[key]+r[bucket])*ratio)-r[bucket]),0)
            -Math.ceil((unassignedTotal-outside)*ratio)-outside;
        return Math.min(byCategory,Math.floor((total(key)+spent)*ratio)-spent);
    };
    const dayOutside=sum(unassigned.filter(t=>t.date===date)),weekOutside=sum(unassigned.filter(t=>t.date>=weekStart));
    const idealToday=carry('ideal','today',1,remainingDays,dayOutside);
    const maxToday=carry('max','today',1,remainingDays,dayOutside);
    const idealWeek=carry('ideal','week',weekRemainingDays+elapsedWeekDays,remainingDays+elapsedWeekDays,weekOutside);
    const maxWeek=carry('max','week',weekRemainingDays+elapsedWeekDays,remainingDays+elapsedWeekDays,weekOutside);
    const excesses=rules.filter(r=>r.ideal<0||r.max<0).map(r=>({name:r.name,ideal:Math.max(0,-r.ideal),max:Math.max(0,-r.max)}));
    function indicator(ideal,max,spent){
        const amount=Math.min(liquidity,max,budgetMax);
        const status=liquidity<0?'Déficit de liquidez':amount<0?'Máximo excedido':ideal<0?'Ideal excedido':'Dentro del ideal';
        return {amount,ideal,max,spent,status,tone:amount<0?'bad':ideal<0?'warn':'ok'};
    }
    return {today:indicator(idealToday,maxToday,sum(exp.filter(t=>t.date===date))),
        week:indicator(idealWeek,maxWeek,sum(activity.filter(t=>t.date>=monday))),
        date,monday,weekEnd,liquidity,budgetIdeal,budgetMax,joint,excesses,rules,
        excluded:excluded.map(b=>({name:b.name,type:budgetType(b),ideal:b.idealAmount,max:b.maxAmount,spent:E.spent(book,b)})),
        remainingDays,next:next?.date,fallback:!next,through:end,protected:current.balance-liquidity,
        commitments:current.commitments,cardReserve:current.cardReserve,otherBudgets:current.budgetReserve-dailyProtected,
        virtual:current.virtual,buffer:book.settings.safetyBuffer||0,nonCommitted:current.raw,plannedDebts:current.plannedDebts};
}
