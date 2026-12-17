import * as E from './engine.mjs';

const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
const norm=x=>String(x??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
const protectedCategory=/^(ahorro|reservas?|emergencias?|contingencias?|objetivos?|metas?)\b/;
const protectedKind=new Set(['savings','reserve','goal','health','extraordinary','emergency','subscription','essential']);
const dailyBudget=b=>b.dailySpending!==false&&(b.dailySpending===true||!protectedKind.has(b.kind)&&!protectedCategory.test(norm(b.category||b.name)));
export const everydayExpense=t=>t.type==='expense'&&!t.historical&&!t.voided&&!t.adjustment&&!t.reconciliationOnly
    &&t.verificationStatus!=='inferred_not_confirmed'&&!t.obligationId&&!t.parentObligationId&&!t.goalObligationId&&!t.goalId
    &&!t.goalPurchaseId&&!t.milestoneId&&!t.financing&&!t.subscriptionId&&!t.salaryBatchId&&!t.cardFee
    &&!t.extraordinary&&t.cardAction!=='payment'&&(t.affectsBalance!==false||t.cardAction==='purchase');

export function spendingPosition(book,date){
    const month=date.slice(0,7), first=month+'-01', monthEnd=E.monthDate(month,31);
    const weekday=(new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
    const monday=E.addDays(date,-weekday), sunday=E.addDays(monday,6);
    const weekStart=monday<first?first:monday;
    const next=E.incomes(book,E.addDays(date,1),E.addDays(date,366))[0];
    const horizon=next?E.addDays(next.date,-1):E.addDays(date,29);
    const end=monthEnd<horizon?monthEnd:horizon;
    const remainingDays=days(date,end)+1;
    const weekEnd=sunday<end?sunday:end;
    const weekRemainingDays=days(date,weekEnd)+1, elapsedWeekDays=days(weekStart,date);
    const current=E.overview(book,date,{horizon});
    const budgets=current.budgets, everyday=budgets.filter(dailyBudget);
    const byId=new Map(everyday.map(b=>[b.id,b]));
    const byName=new Map(everyday.map(b=>[norm(b.category||b.name),b]));
    const excluded=new Set(budgets.filter(b=>!dailyBudget(b)).map(b=>b.id));
    const activity=book.transactions.filter(t=>t.date>=(monday<first?monday:first)&&t.date<=date
        &&everydayExpense(t)&&!excluded.has(t.budgetId)&&!protectedCategory.test(norm(t.category)));
    const exp=activity.filter(t=>t.date>=first);
    const actual=t=>byId.get(t.budgetId)||(!t.budgetId?byName.get(norm(t.category)):null);
    const unassigned=exp.filter(t=>!actual(t));
    const sum=rows=>rows.reduce((n,t)=>n+t.amount,0);
    const todayExpenses=sum(exp.filter(t=>t.date===date));
    const weekExpenses=sum(activity.filter(t=>t.date>=monday));
    const weekInMonth=sum(exp.filter(t=>t.date>=weekStart));
    const dailyRules=everyday.map(b=>{
        const matches=exp.filter(t=>actual(t)?.id===b.id);
        // Explicit budget postings are already included in spent(). Only add category matches without a budget ID.
        const committed=current.essentials.filter(o=>o.budgetId===b.id&&o.dueDate?.slice(0,7)===month).reduce((n,o)=>n+o.remaining,0);
        const consumption=E.spent(book,b)+sum(matches.filter(t=>!t.budgetId))+committed;
        const today=sum(matches.filter(t=>t.date===date)), week=sum(matches.filter(t=>t.date>=weekStart));
        const ideal=b.idealAmount-consumption,max=b.maxAmount-consumption;
        return {b,ideal,max,today,week,consumption};
    });
    const dailyProtected=dailyRules.filter(r=>r.b.protected&&(!r.b.reserveAtEnd||!r.b.protectUntil||r.b.protectUntil<=current.horizon))
        .reduce((n,{b})=>n+Math.max(0,E.budgetLeft(book,b)-current.essentials.filter(o=>o.budgetId===b.id).reduce((v,o)=>v+o.remaining,0)),0);
    const liquidity=current.raw+dailyProtected;
    const entered=sum(unassigned), outsideToday=sum(unassigned.filter(t=>t.date===date)), outsideWeek=sum(unassigned.filter(t=>t.date>=weekStart));
    const carry=(key,used,numerator,denominator,outside)=>{
        const available=dailyRules.reduce((n,r)=>n+Math.floor(Math.max(0,r[key]+r[used])*numerator/denominator)-r[used],0);
        return available-Math.ceil(Math.max(0,entered-outside)*numerator/denominator)-outside;
    };
    const budgetIdeal=dailyRules.reduce((n,r)=>n+r.ideal,0)-entered,budgetMax=dailyRules.reduce((n,r)=>n+r.max,0)-entered;
    const idealToday=carry('ideal','today',1,remainingDays,outsideToday);
    const maxToday=carry('max','today',1,remainingDays,outsideToday);
    const idealWeek=carry('ideal','week',weekRemainingDays+elapsedWeekDays,remainingDays+elapsedWeekDays,outsideWeek);
    const maxWeek=carry('max','week',weekRemainingDays+elapsedWeekDays,remainingDays+elapsedWeekDays,outsideWeek);
    const categoryExcess=dailyRules.reduce((n,r)=>n+Math.max(0,-r.max),0);
    const anyIdealOver=dailyRules.some(r=>r.ideal<0);
    function indicator(ideal,max,spent,used=spent){
        const real=Math.min(liquidity,max,budgetMax);
        const tone=real<0||categoryExcess?'bad':ideal<0||anyIdealOver?'warn':'ok';
        return {amount:real,ideal:ideal+used,max:max+used,spent,tone};
    }
    return {today:indicator(idealToday,maxToday,todayExpenses),week:indicator(idealWeek,maxWeek,weekExpenses,weekInMonth),
        liquidity,budgetIdeal,budgetMax,categoryExcess,remainingDays,next:next?.date,fallback:!next,
        monthLimited:end!==horizon||monday<first,through:end,protected:current.balance-liquidity,commitments:current.commitments,
        cardReserve:current.cardReserve,otherBudgets:current.budgetReserve-dailyProtected,virtual:current.virtual,buffer:book.settings.safetyBuffer||0};
}
