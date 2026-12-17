export const budgetTypes={
    daily:'Cotidiano',fixed:'Fijo o programado',extraordinary:'Extraordinario',
    goal:'Objetivo personal',savings:'Ahorro',contingency:'Contingencia'
};
export const budgetKey=value=>String(value??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
const everyday=/^(?:daily|cotidiano|alimentacion|supermercado[s]?|comida|despensa|combustible|transporte|ocio|farmacia|medicamentos|gastos cotidianos)$/;
const special=/\b(navidad|vacaciones|viaje|viajes|fiestas|extraordinari[oa]s?)\b/;
export function namedSpecialBudget(value,kind){
    const label=budgetKey(value);
    if(special.test(label)||/^(holiday|holidays|vacation|vacations|extraordinary)$/.test(label)||kind==='extraordinary')return 'extraordinary';
    if(/\b(objetivo[s]?|meta[s]?|goal[s]?)\b/.test(label)||kind==='goal')return 'goal';
    if(/\b(ahorro|savings)\b/.test(label)||kind==='savings')return 'savings';
    if(/\b(contingencia[s]?|emergencia[s]?|reserva[s]?)\b/.test(label)||['reserve','emergency'].includes(kind))return 'contingency';
    if(/\b(suscripcion(?:es)?|consultas?|limpieza|mantenimiento|programad[oa]s?|subscription|fixed)\b/.test(label)||['health','subscription','essential'].includes(kind))return 'fixed';
    return null;
}
export function budgetType(b){
    if(Object.hasOwn(budgetTypes,b.spendingClass))return b.spendingClass;
    if(b.dailySpending===true)return 'daily';
    const label=budgetKey(b.category||b.name), key=budgetKey(b.seriesId||b.id);
    return namedSpecialBudget(label,b.kind)||(b.dailySpending!==false&&(everyday.test(label)||everyday.test(key))?'daily':'fixed');
}
export const isDaily=b=>budgetType(b)==='daily';
export const budgetExpense=t=>t.type==='expense'&&!t.voided&&!t.historical
    &&(t.affectsBalance!==false||t.cardAction==='purchase')&&!t.reconciliationOnly&&!t.adjustment&&t.cardAction!=='payment';
export const everydayExpense=t=>budgetExpense(t)&&t.verificationStatus!=='inferred_not_confirmed'
    &&!t.obligationId&&!t.parentObligationId&&!t.goalObligationId&&!t.goalId&&!t.goalPurchaseId&&!t.milestoneId
    &&!t.financing&&!t.subscriptionId&&!t.salaryBatchId&&!t.cardFee&&!t.extraordinary;

export function budgetTransaction(book,b,t){
    if(!budgetExpense(t))return false;
    if(t.budgetId===b.id)return true;
    if(t.date?.slice(0,7)!==b.period)return false;
    if(t.budgetId&&book.budgets.some(child=>child.id===t.budgetId&&(child.componentOf===b.id||child.overlapReview===b.id)))return true;
    return !t.budgetId&&isDaily(b)&&everydayExpense(t)&&!!t.category
        &&[b.category||b.name,...(b.componentCategories||[])].some(k=>budgetKey(k)===budgetKey(t.category));
}
export function dailyPlan(book,date){
    const plan=book.planning?.dailyBudgets?.[date.slice(0,7)];
    if(!plan||plan.asOf&&plan.asOf>date||![plan.ideal,plan.max].every(n=>Number.isSafeInteger(n)&&n>=0)||plan.max<plan.ideal)return null;
    const month=date.slice(0,7);
    if(Array.isArray(plan.budgetIds)&&plan.budgetIds.length&&plan.budgetIds.every(id=>archivedBudgetTarget(book,id,month)))return null;
    if(!Array.isArray(plan.budgetIds)){
        const candidates=book.budgets.filter(b=>!b.componentOf&&!b.overlapReview&&isDaily(b)
            &&(b.period===month||b.period<month&&!b.oneOff&&!b.monthOverride));
        if(candidates.length&&candidates.every(b=>budgetArchived(book,b,month)))return null;
    }
    return plan;
}

// Each eligible posting has one owner, including legacy components of an aggregate.
export function dailyOwner(book,budgets,t){
    if(!everydayExpense(t))return null;
    const daily=budgets.filter(isDaily);
    if(t.budgetId)return daily.find(b=>budgetTransaction(book,b,t))||null;
    if(!t.category)return null;
    const explicitlyExcluded=budgets.some(b=>!isDaily(b)&&budgetKey(b.category||b.name)===budgetKey(t.category));
    const matches=daily.filter(b=>budgetTransaction(book,b,t));
    return !explicitlyExcluded&&matches.length===1?matches[0]:null;
}

export function dailyPostings(book,budgets,date,plan){
    const month=date.slice(0,7);
    return book.transactions.filter(t=>{
        if(t.date?.slice(0,7)!==month||t.date>date)return false;
        const owner=dailyOwner(book,budgets,t);
        return owner&&(!Array.isArray(plan?.budgetIds)||plan.budgetIds.includes(owner.id));
    });
}

export function jointBudgetBalance(book,budgets,date,plan=dailyPlan(book,date)){
    if(!plan)return null;
    const postings=dailyPostings(book,budgets,date,plan);
    const posted=postings.reduce((sum,t)=>sum+t.amount,0);
    const historical=plan.remaining?0:budgets.filter(b=>isDaily(b)&&(!Array.isArray(plan.budgetIds)||plan.budgetIds.includes(b.id)))
        .reduce((sum,b)=>sum+(b.spent||0),0);
    const captured=plan.remaining?(plan.baselineMovements||[]).reduce((sum,t)=>sum+t.amount,0):0;
    // A correction to a captured posting affects the remaining amount only by its net change.
    const consumed=posted+historical-captured;
    return {plan,postings,consumed,ideal:plan.ideal-consumed,max:plan.max-consumed,review:!!plan.baselineReview};
}

export function budgetArchived(book,b,month=b.period){
    const from=book.planning?.archivedBudgetSeries?.[b.seriesId||b.id];
    return !!(from&&month>=from||b.archived&&b.period===month);
}

export function archivedBudgetTarget(book,id,month){
    const exact=book.budgets.find(b=>b.id===id);
    if(exact)return budgetArchived(book,exact,month)||!!exact.archived;
    const pattern=/^(.*):(\d{4}-\d{2})$/.exec(id);
    if(!pattern)return false;
    const from=book.planning?.archivedBudgetSeries?.[pattern[1]];
    return !!(from&&month>=from);
}

export function budgetDeletionBlocked(book,b){
    const key=b.seriesId||b.id;
    const ids=new Set([b.id]);
    if(!b.oneOff&&!b.monthOverride){
        ids.add(key);
        if(book.budgets.some(other=>other.id!==b.id&&(other.seriesId||other.id)===key))return true;
    }
    const matches=value=>typeof value==='string'&&(ids.has(value)||!b.oneOff&&!b.monthOverride&&
        value.startsWith(key+':')&&/^\d{4}-\d{2}$/.test(value.slice(key.length+1)));
    const scan=value=>matches(value)||value&&typeof value==='object'&&Object.entries(value).some(([k,v])=>matches(k)||scan(v));
    const {budgets,planning,...rest}=book;
    const {archivedBudgetSeries,...settings}=planning||{};
    return budgets.some(budget=>budget!==b&&scan(budget))||!!scan(settings)||!!scan(rest);
}
