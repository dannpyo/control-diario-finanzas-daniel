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
    return plan;
}
