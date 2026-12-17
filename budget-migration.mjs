import * as E from './engine.mjs';
import {budgetKey,budgetTransaction,budgetType,isDaily,dailyPostings} from './budget-policy.mjs';

const amount=value=>Number.isSafeInteger(value)&&value>=0;
const month=value=>typeof value==='string'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)
    &&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const dateOf=value=>typeof value==='string'?value.slice(0,10):null;
const list=source=>Array.isArray(source)?source:Object.entries(source||{}).map(([key,value])=>
    typeof value==='object'&&value!==null?{key,...value}:{key,amount:value});
const labels=b=>[b.id,b.seriesId,b.name,b.category].filter(Boolean).map(budgetKey);
const matches=(b,key)=>labels(b).includes(budgetKey(key));

export function freezeBudgetBaseline(book,b,{source=b,asOf=b.remainingPlanAsOf,match=budgetTransaction}={}){
    const transactions=book.transactions.filter(t=>match(book,b,t));
    const prior=transactions.filter(t=>t.date<asOf), sameDay=transactions.filter(t=>t.date===asOf);
    const sum=rows=>rows.reduce((n,t)=>n+t.amount,0);
    const opening=b.spent||0, lower=opening+sum(prior), upper=lower+sum(sameDay);
    const manual=source.spentAtPlan;
    const ids=source.includedMovementIds;
    if(Array.isArray(ids)&&new Set(ids).size===ids.length&&ids.every(id=>transactions.some(t=>t.id===id&&t.date<=asOf)))
        return {spentAtPlan:opening+sum(transactions.filter(t=>ids.includes(t.id))),includedMovementIds:ids};
    if(amount(manual))return {spentAtPlan:manual};
    const cutoff=source.plannedAt||source.createdAt||(String(source.asOf||'').includes('T')?source.asOf:null);
    const sameWithTime=sameDay.filter(t=>t.createdAt&&Number.isFinite(Date.parse(t.createdAt)));
    if(cutoff&&Number.isFinite(Date.parse(cutoff))&&sameWithTime.length===sameDay.length){
        const included=prior.concat(sameWithTime.filter(t=>Date.parse(t.createdAt)<=Date.parse(cutoff)));
        return {spentAtPlan:opening+sum(included),includedMovementIds:included.map(t=>t.id)};
    }
    const candidates=[
        [source.monthlyTotal??source.monthlyIdeal??source.idealAmount,source.remainingIdeal??b.remainingIdeal],
        [source.monthlyMax??source.maxAmount,source.remainingMax??b.remainingMax]
    ].filter(([total,left])=>amount(total)&&amount(left)).map(([total,left])=>total-left);
    if(candidates.length&&candidates.every(v=>v===candidates[0])&&candidates[0]>=lower&&candidates[0]<=upper){
        // A consistent total and remainder can establish the amount. The individual postings may still need review.
        const possible=candidates[0]===lower||candidates[0]===upper;
        return {spentAtPlan:candidates[0],...(possible?{includedMovementIds:(candidates[0]===lower?prior:prior.concat(sameDay)).map(t=>t.id)}:{baselineReview:true})};
    }
    return {spentAtPlan:lower,includedMovementIds:prior.map(t=>t.id),...(sameDay.length||candidates.length?{baselineReview:true}:{})};
}

export function migrateBudgets(book){
    const plan=book.planning;
    const legacy=plan?.decemberRemaining;
    const legacyPeriod=legacy?.period||legacy?.month||dateOf(legacy?.asOf||plan?.asOf||legacy?.cutoffDate||book.metadata.cutoffDate)?.slice(0,7);
    const missingJoint=amount(legacy?.dailyIdeal)&&!plan?.dailyBudgets?.[legacyPeriod];
    if(legacy&&typeof legacy==='object'&&(!plan.remainingBudgetMigrationV251||missingJoint)){
        const {period,month:periodMonth,asOf,cutoffDate,budgets,categories,remainingByCategory,items,allocations,
            dailyIdeal,dailyMax,holidayIdeal,holidayMax,...entries}=legacy;
        const effective=dateOf(asOf||plan.asOf||cutoffDate||book.metadata.cutoffDate);
        const periodFallback=period||periodMonth||effective?.slice(0,7);
        const rows=plan.remainingBudgetMigrationV251?[]:list(budgets||categories||remainingByCategory||items||allocations||entries);
        let aggregated=book.budgets.find(b=>b.period===periodFallback&&!b.archived&&
            (['daily','cotidiano','gastos cotidianos'].some(key=>matches(b,key))||Array.isArray(b.componentCategories)));
        if(aggregated)aggregated.spendingClass??='daily';
        for(const item of rows){
            if(!item||typeof item!=='object')continue;
            const key=item.budgetId||item.seriesId||item.id||item.category||item.name||item.key;
            const sourceDate=dateOf(item.remainingPlanAsOf||item.asOf||effective);
            const period=item.period||item.month||periodFallback;
            const ideal=item.remainingIdeal??item.idealRemaining??item.ideal??item.min??item.available??item.remaining??item.amount;
            const max=item.remainingMax??item.maxRemaining??item.max??ideal;
            if(!key||!day(sourceDate)||!month(period)||!amount(ideal)||!amount(max)||max<ideal)continue;
            const candidates=book.budgets.filter(b=>b.period===period&&matches(b,key));
            const id='legacy-remaining:'+period+':'+key;
            let target=candidates.find(b=>!b.id.startsWith('legacy-remaining:'))||candidates[0]||book.budgets.find(b=>b.id===id);
            if(!target){
                target={id,seriesId:item.seriesId||key,name:item.name||item.category||key,period,
                    oneOff:true,monthOverride:true,protected:item.protected??true,amount:0,spent:0};
                book.budgets.push(target);
            }
            target.spendingClass??=budgetType({...target,spendingClass:item.spendingClass});
            const explicitComponent=aggregated&&(
                item.componentOf===aggregated.id||item.parentBudgetId===aggregated.id||
                (aggregated.componentCategories||[]).some(name=>budgetKey(name)===budgetKey(key))||
                (aggregated.components||[]).some(name=>budgetKey(name)===budgetKey(key)));
            if(aggregated&&target!==aggregated&&period===periodFallback&&(isDaily(target)||explicitComponent)){
                if(explicitComponent||target.id.startsWith('legacy-remaining:')&&categories&&amount(dailyIdeal)&&!candidates.some(b=>b!==target)){
                    target.componentOf=aggregated.id;
                    target.archived=true;
                    aggregated.componentCategories=[...new Set([...(aggregated.componentCategories||[]),target.category||target.name,key])];
                }else if(!target.componentOf){
                    target.overlapReview=aggregated.id;
                }
            }
            // Prior conversions used the book cutoff and discarded same-day ambiguity.
            const asOfChanged=target.legacyRemainingApplied&&target.remainingPlanAsOf!==sourceDate;
            const source={...item,asOf:item.asOf||asOf||plan.asOf,remainingIdeal:ideal,remainingMax:max};
            if(!target.remainingPlanAsOf||asOfChanged){
                Object.assign(target,{remainingPlanAsOf:sourceDate,remainingIdeal:ideal,remainingMax:max,legacyRemainingApplied:true},
                    freezeBudgetBaseline(book,target,{source,asOf:sourceDate}));
            }else if(item.spentAtPlan==null&&book.transactions.some(t=>t.date===sourceDate&&budgetTransaction(book,target,t))&&source.includedMovementIds==null){
                Object.assign(target,freezeBudgetBaseline(book,target,{source,asOf:sourceDate}));
            }
        }
        if(aggregated&&!plan.remainingBudgetMigrationV251){
            // Parts that existed before migration keep their IDs and remain visible as details.
            for(const b of book.budgets.filter(b=>b.period===periodFallback&&b!==aggregated&&b.id.startsWith('legacy-remaining:')&&!b.componentOf&&isDaily(b))){
                const key=b.category||b.name;
                const known=(aggregated.componentCategories||[]).some(name=>budgetKey(name)===budgetKey(key));
                if(known){b.componentOf=aggregated.id;b.archived=true;}
                else b.overlapReview??=aggregated.id;
            }
        }
        const scalarRows=book.budgets.filter(b=>b.period===periodFallback&&/^legacy-remaining:[^:]+:(dailyIdeal|dailyMax|holidayIdeal|holidayMax)$/i.test(b.id));
        for(const b of scalarRows)b.archived=true;
        if(month(periodFallback)&&day(effective)&&amount(dailyIdeal)&&amount(dailyMax??dailyIdeal)&&(dailyMax??dailyIdeal)>=dailyIdeal){
            plan.dailyBudgets??={};
            if(!plan.dailyBudgets[periodFallback]){
                const components=book.budgets.filter(b=>b.period===periodFallback&&!b.archived&&!b.overlapReview&&isDaily(b));
                if(!components.length){
                    const b={id:'legacy-remaining:'+periodFallback+':daily',name:'Gasto cotidiano',period:periodFallback,spendingClass:'daily',
                        amount:dailyIdeal,idealAmount:dailyIdeal,maxAmount:dailyMax??dailyIdeal,oneOff:true,protected:true};
                    book.budgets.push(b);components.push(b);
                }
                aggregated??=components.length===1?components[0]:null;
                for(const b of scalarRows.filter(b=>/:(dailyIdeal|dailyMax)$/i.test(b.id)))if(aggregated)b.componentOf=aggregated.id;
                const joint={asOf:effective,endMode:'income',remaining:true,ideal:dailyIdeal,max:dailyMax??dailyIdeal};
                const match=(s,b,t)=>components.some(c=>budgetTransaction(s,c,t));
                const shadow={spent:components.reduce((n,b)=>n+(b.spent||0),0)};
                Object.assign(joint,freezeBudgetBaseline(book,shadow,{source:{...legacy,...joint,
                    asOf:asOf||plan.asOf,remainingIdeal:dailyIdeal,remainingMax:dailyMax??dailyIdeal},asOf:effective,match}));
                plan.dailyBudgets[periodFallback]=joint;
            }
        }
        if(!plan.remainingBudgetMigrationV251&&month(periodFallback)&&day(effective)&&amount(holidayIdeal)&&amount(holidayMax??holidayIdeal)&&(holidayMax??holidayIdeal)>=holidayIdeal){
            const original=book.budgets.find(b=>b.period===periodFallback&&['holiday','navidad','fiestas'].some(key=>matches(b,key)));
            const holiday=original||{id:'legacy-remaining:'+periodFallback+':holiday',name:'Fiestas',period:periodFallback,amount:0,spent:0,protected:true};
            if(!original)book.budgets.push(holiday);
            for(const b of scalarRows.filter(b=>/:(holidayIdeal|holidayMax)$/i.test(b.id)))b.componentOf=holiday.id;
            holiday.spendingClass??='extraordinary';
            Object.assign(holiday,{oneOff:true,monthOverride:true,remainingPlanAsOf:effective,remainingIdeal:holidayIdeal,remainingMax:holidayMax??holidayIdeal},
                freezeBudgetBaseline(book,holiday,{source:{asOf:asOf||plan.asOf},asOf:effective}));
        }
        plan.remainingBudgetMigrationV251=true;
    }
    migrateJointBaselines(book);
    for(const b of book.budgets){
        if(b.remainingPlanAsOf&&b.remainingIdeal!=null&&!amount(b.spentAtPlan)){
            Object.assign(b,freezeBudgetBaseline(book,b,{source:b}));
        }
    }
}

function migrateJointBaselines(book){
    const planning=book.planning;
    for(const [period,plan] of Object.entries(planning?.dailyBudgets||{})){
        if(!plan?.remaining||plan.baselineVersion===2)continue;
        const legacy=planning.decemberRemaining;
        const source=legacy&&(legacy.period||legacy.month||dateOf(legacy.asOf||planning.asOf))?.slice(0,7)===period?legacy:null;
        const moment=[plan.createdAt,plan.plannedAt,source?.plannedAt,source?.asOf,planning.asOf]
            .find(value=>typeof value==='string'&&value.includes('T')&&dateOf(value)===plan.asOf&&Number.isFinite(Date.parse(value)));
        const budgets=day(plan.asOf)?E.budgetView(book,plan.asOf):[];
        const available=day(plan.asOf)?dailyPostings(book,budgets,plan.asOf,plan):[];
        const ids=plan.includedMovementIds;
        const fromIds=Array.isArray(ids)&&new Set(ids).size===ids.length?ids.map(id=>available.find(t=>t.id===id)):null;
        const at=moment?Date.parse(moment):null;
        const unchanged=t=>!t.edits?.length||at!=null&&t.edits.every(e=>Date.parse(e.at)<=at);
        const within=t=>at==null||!t.createdAt||Number.isFinite(Date.parse(t.createdAt))&&Date.parse(t.createdAt)<=at;
        const opening=budgets.filter(b=>isDaily(b)&&(!Array.isArray(plan.budgetIds)||plan.budgetIds.includes(b.id))).reduce((n,b)=>n+(b.spent||0),0);
        const exactIds=fromIds?.every(t=>t&&unchanged(t)&&within(t))&&amount(plan.spentAtPlan)
            &&fromIds.reduce((n,t)=>n+t.amount,opening)===plan.spentAtPlan;
        // With no recorded selection, only a complete timestamp record can identify the original postings.
        const byTime=at!=null&&available.every(t=>Number.isFinite(Date.parse(t.createdAt))&&unchanged(t))?available.filter(within):null;
        const exactTime=byTime&&(!amount(plan.spentAtPlan)||byTime.reduce((n,t)=>n+t.amount,opening)===plan.spentAtPlan);
        const known=!plan.baselineReview&&(exactIds?fromIds:exactTime?byTime:null);
        plan.baselineVersion=2;
        plan.createdAt=moment?new Date(moment).toISOString():null;
        plan.baselineMovements=(known||[]).map(t=>({id:t.id,amount:t.amount}));
        plan.baselineReview=!known;
    }
}
