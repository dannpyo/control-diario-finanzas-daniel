import {budgetTransaction,isDaily,dailyPlan,dailyPostings,jointBudgetBalance,budgetArchived,archivedBudgetTarget} from './budget-policy.mjs';
import * as C from './cards.mjs';
export {cardLedger,cardMetrics,cycle,correctPurchaseCycle,purchaseWarnings,promotionQuote,minimumStatus,statementRemaining,alerts as cardAlerts} from './cards.mjs';
export const money=n=>new Intl.NumberFormat('es-PY',{maximumFractionDigits:0}).format(n)+' ₲';
export const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const addDays=(d,n)=>{let x=new Date(d+'T12:00:00Z');x.setUTCDate(x.getUTCDate()+n);return x.toISOString().slice(0,10)};
export const monthDate=(m,day)=>{let [y,k]=m.split('-').map(Number);return m+'-'+String(Math.min(day,new Date(Date.UTC(y,k,0)).getUTCDate())).padStart(2,'0')};
export const nextMonth=m=>addDays(monthDate(m,31),1).slice(0,7);
export const uid=()=>crypto.randomUUID();
export function empty(){return {schemaVersion:2,metadata:{id:uid(),cutoffDate:today(),currency:'PYG',timezone:'America/Asuncion'},settings:{darkMode:false,safetyBuffer:0},accounts:[],incomes:{fixed:[],scheduled:[],salaryChanges:[],variableRecurring:{}},recurringExpenses:[],loans:[],cards:[],promotions:[],obligations:[],subscriptions:[],budgets:[],goals:[],reserves:[],transactions:[],categories:['Alimentación','Transporte','Otros'],projection:{},pending:[]}}
const int=x=>Number.isSafeInteger(x)&&x>=0;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && addDays(value, 0) === value;
const validMonth = value => typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
const validId = value => typeof value === 'string' && value.trim().length > 0;

export function validate(s) {
    const cutoff = s?.metadata?.cutoffDate;
    if (s?.schemaVersion !== 2 || !validDate(cutoff) || cutoff < '2000-01-01' || cutoff > '2100-12-31') {
        throw Error('Se requiere respaldo V2 con fecha de corte válida');
    }
    if (s.metadata.currency != null && s.metadata.currency !== 'PYG') throw Error('La moneda debe ser PYG');
    if (!isRecord(s.settings) || !int(s.settings.safetyBuffer ?? 0)) throw Error('Configuración inválida');
    for (const key of ['accounts', 'obligations', 'transactions', 'reserves', 'budgets', 'loans', 'cards',
        'goals', 'recurringExpenses', 'subscriptions']) {
        if (!Array.isArray(s[key])) throw Error('Falta ' + key);
        const ids = new Set();
        for (const row of s[key]) {
            if (!isRecord(row) || !validId(row.id) || ids.has(row.id)) throw Error('ID inválido o duplicado en ' + key);
            ids.add(row.id);
            if (row.amount != null && !int(row.amount)) throw Error('Importe inválido en ' + key);
        }
    }
    if(s.settings.essentialDaily!=null&&(!int(s.settings.essentialDaily)||s.settings.essentialDaily>Math.floor(Number.MAX_SAFE_INTEGER/366)))
        throw Error('Importe esencial diario inválido');
    const replans=s.planning?.dailyReplans;
    if(replans!=null&&(!Array.isArray(replans)||replans.some(p=>!isRecord(p)||!validId(p.id)
        ||!validDate(p.asOf)||!validDate(p.through)||p.asOf>p.through||!int(p.ideal)||!int(p.max)||p.max<p.ideal
        ||!Array.isArray(p.baselineMovements)||p.baselineMovements.some(t=>!isRecord(t)||!validId(t.id)||!int(t.amount))
        ||[p.incomeAliases,p.incomeReceipts].some(ids=>!Array.isArray(ids)||!ids.every(validId)))))
        throw Error('Replanificación cotidiana inválida');
    if (!Array.isArray(s.categories) || s.categories.some(c => !validId(c))) throw Error('Categorías inválidas');
    if (!isRecord(s.incomes) || ['scheduled', 'fixed'].some(key => !Array.isArray(s.incomes[key]))) {
        throw Error('Ingresos inválidos');
    }
    if (s.incomes.salaryChanges != null && !Array.isArray(s.incomes.salaryChanges)) throw Error('Cambios de sueldo inválidos');
    for (const income of s.incomes.scheduled) {
        if (!isRecord(income) || !validId(income.id) || !int(income.amount)
            || (income.date != null && !validDate(income.date))) throw Error('Ingreso previsto inválido');
    }
    for (const expense of s.recurringExpenses) {
        if ((expense.startMonth != null && !validMonth(expense.startMonth))
            || (expense.endMonth != null && !validMonth(expense.endMonth))) throw Error('Periodo recurrente inválido');
    }
    for (const obligation of s.obligations) {
        if (obligation.dueDate != null && !validDate(obligation.dueDate)) throw Error('Vencimiento inválido');
        const plan = obligation.repaymentPlan;
        if (plan != null && (!validMonth(plan.startMonth) || !int(plan.monthlyAmount) || !plan.monthlyAmount
            || !Number.isInteger(plan.day) || plan.day < 1 || plan.day > 31)) throw Error('Plan de pagos inválido');
    }
    const targets = new Set();
    for (const reserve of s.reserves) {
        if (!validId(reserve.targetId) || !int(reserve.amount) || !int(reserve.paidAtCreation ?? 0)
            || (!reserve.released && targets.has(reserve.targetId))) throw Error('Reserva inválida o duplicada');
        if (!reserve.released) targets.add(reserve.targetId);
    }
    const accounts = new Set(s.accounts.map(account => account.id));
    if (s.accounts.some(account => !int(account.openingBalance))) throw Error('Saldo inicial inválido');
    for (const t of s.transactions) {
        if (!int(t.amount)) throw Error('Movimiento inválido');
        if (t.historical) continue;
        if (!validDate(t.date) || t.date < cutoff) throw Error('Fecha de movimiento inválida o anterior al corte');
        if (!['income', 'expense', 'transfer'].includes(t.type)) throw Error('Tipo de movimiento inválido');
        if (t.affectsBalance !== false && !accounts.has(t.accountId)) throw Error('Cuenta de movimiento no existe');
        if (t.type === 'transfer' && (!accounts.has(t.toAccountId) || t.toAccountId === t.accountId)) {
            throw Error('Cuenta destino inválida');
        }
    }
    for(const b of s.budgets){
        if(['idealAmount','maxAmount','remainingIdeal','remainingMax'].some(k=>b[k]!=null&&!int(b[k]))||b.maxAmount!=null&&b.idealAmount>b.maxAmount||b.remainingMax!=null&&b.remainingIdeal>b.remainingMax)throw Error('Importes de presupuesto inválidos');
    }
    if(new Set(s.incomes.scheduled.map(i=>i.id)).size!==s.incomes.scheduled.length)throw Error('Ingreso previsto duplicado');
    for(const i of s.incomes.scheduled)if(i.invoicedAmount!=null&&!int(i.invoicedAmount))throw Error('Importe facturado inválido');
    if(s.planning?.holidays!=null&&(!Array.isArray(s.planning.holidays)||!s.planning.holidays.every(validDate)))throw Error('Feriados inválidos');
    return C.validateCards(s);
}
export const active=s=>s.transactions.filter(t=>!t.voided&&!t.historical&&t.affectsBalance!==false);
export function accountBalance(s,id,through){return (s.accounts.find(a=>a.id===id)?.openingBalance||0)+active(s).filter(t=>!through||t.date<=through).reduce((v,t)=>v+(t.accountId===id?(t.type==='income'?t.amount:-t.amount):0)+(t.type==='transfer'&&t.toAccountId===id?t.amount:0),0)}
export const balance=s=>s.accounts.reduce((v,a)=>v+accountBalance(s,a.id),0);
export const paid=(s,id)=>s.transactions.filter(t=>!t.voided&&(t.historical?t.historicalSettlement===true:t.affectsBalance!==false||t.goalPurchaseId&&t.merchantPaid!=null)).filter(t=>(t.obligationId===id||t.parentObligationId===id||t.goalObligationId===id)&&t.type==='expense').reduce((v,t)=>v+(t.goalObligationId===id?t.merchantPaid??t.amount:t.amount),0);
function appliedToReserve(s,id){
    const goal=s.goals.find(g=>g.id===id||g.obligationId===id||g.paymentPlan?.some(m=>m.id===id));
    if(!goal)return paid(s,id);
    const target=goal.paymentPlan?.find(m=>m.id===id);
    const milestoneCash=new Map();
    const record=(milestoneId,amount)=>milestoneCash.set(milestoneId,(milestoneCash.get(milestoneId)||0)+amount);
    for(const t of active(s).filter(t=>t.type==='expense'&&t.goalId===goal.id&&t.cardAction!=='payment'))record(t.milestoneId,t.amount);
    for(const card of s.cards){
        for(const b of C.cardLedger(s,card).buckets.filter(x=>x.installment&&x.purchase.goalId===goal.id))record(b.purchase.milestoneId,b.paid||0);
    }
    if(target)return milestoneCash.get(id)||0;
    let amount=0;
    for(const [key,value] of milestoneCash){
        const specific=s.reserves.find(r=>!r.released&&r.targetId===key);
        amount+=Math.max(0,value-(specific?.amount||0));
    }
    const linked=id===goal.obligationId?s.transactions.filter(t=>!t.voided&&!t.goalId&&t.type==='expense'&&
        (t.obligationId===id||t.parentObligationId===id)).reduce((n,t)=>n+t.amount,0):0;
    return amount+linked;
}
export const effectiveReserve=(s,r)=>Math.max(0,r.amount-Math.max(0,appliedToReserve(s,r.targetId)-(r.paidAtCreation||0)));
export const reserved=(s,id)=>s.reserves.filter(r=>r.targetId===id&&!r.released).reduce((v,r)=>v+effectiveReserve(s,r),0);
export const left=(s,o)=>s.cards.some(c=>c.id===o.id)?C.cardLedger(s,s.cards.find(c=>c.id===o.id)).oldDebt:Math.max(0,o.amount-paid(s,o.id));
export const spent=(s,b)=>(b.spent||0)+s.transactions.filter(t=>budgetTransaction(s,b,t)).reduce((n,t)=>n+t.amount,0);
export const budgetLeft=(s,b)=>Math.max(0,b.amount-spent(s,b));
function subscriptionObligations(s, through, existing) {
    const renewals = [];
    for (const sub of s.subscriptions) {
        if (!sub.planRenewal || !sub.nextChargeDate || ['paused','cancelled','archived','inactive'].includes(sub.status)) continue;
        const annual = sub.frequency === 'annual';
        const first = sub.nextChargeDate.slice(0,7);
        for (let month = first; month <= through.slice(0,7); month = nextMonth(month)) {
            if (annual && month.slice(5) !== first.slice(5)) continue;
            const date = monthDate(month, Number(sub.nextChargeDate.slice(8)));
            if (date < s.metadata.cutoffDate || date > through) continue;
            const period = annual ? month.slice(0,4) : month;
            const id = `subscription:${sub.id}:${period}`;
            if (existing.has(id) || s.transactions.some(t => !t.voided && t.subscriptionId === sub.id && t.obligationId !== id
                && (t.subscriptionPeriod||t.date?.slice(0,annual?4:7)) === period)) continue;
            const amount = (sub.amount ?? sub.realMonthlyAmount ?? 0) + (sub.taxAmount ?? 0) + (sub.extraAmount ?? 0);
            renewals.push({id,name:sub.name,amount,dueDate:date,essential:true,kind:'subscription',
                status:'pending',budgetId:sub.budgetId,subscriptionId:sub.id,subscriptionPeriod:period});
        }
    }
    return renewals;
}

function healthEntries(s,through,maximum=false){
    const config=s.planning?.psychology;
    const visits=Array.isArray(config)?config:config?.visits||[];
    return visits.filter(x=>x.id&&x.date&&x.date<=through&&(['planned','confirmed','realized'].includes(x.status)||maximum&&['optional','tentative'].includes(x.status))
        &&!s.obligations.some(o=>o.id===x.id)).map(x=>({...x,amount:x.amount??config.prices?.[x.visitType]??0,
            dueDate:x.date,kind:'health',name:x.name||'Consulta de salud',essential:true}));
}
export function obligations(s,through,{maximum=false}={}){const refinanced=new Set(s.loans.filter(l=>l.status==='refinanced').map(l=>l.id));const a=s.obligations.map(o=>{const l=s.loans.find(l=>l.id===(o.loanId||o.sourceId));const rule=s.planning?.salaryWithholding?.[l?.id||o.id];return {...o,loanId:o.loanId??l?.id,essential:o.essential??!!l,collectionMode:o.collectionMode??l?.collectionMode??rule?.collectionMode,salarySourceId:o.salarySourceId??l?.salarySourceId??rule?.sourceId,salaryOccurrenceId:o.salaryOccurrenceId??l?.salaryOccurrenceId??rule?.occurrenceId,salaryPayoutId:o.salaryPayoutId??l?.salaryPayoutId??rule?.payoutId,salaryIncomeInstitution:o.salaryIncomeInstitution??l?.salaryIncomeInstitution??rule?.institution}}).filter(o=>!['cancelled','paid','archived'].includes(o.status)&&!refinanced.has(o.sourceId)&&!refinanced.has(o.loanId));const ids=new Set(s.obligations.map(o=>o.id));
for(const loan of s.loans.filter(l=>!['refinanced','paid','cancelled','archived'].includes(l.status))){
    const matched=new Set();
    for(const [index,x] of (Array.isArray(loan.paymentSchedule)?loan.paymentSchedule:[]).entries()){
        const dueDate=x.dueDate||x.date,amount=x.amount??x.installmentAmount;
        const existing=s.obligations.find(o=>!matched.has(o.id)&&(o.id===x.id||((o.loanId||o.sourceId)===loan.id&&o.dueDate===dueDate&&o.amount===amount)));
        if(existing){matched.add(existing.id);continue;}
        const id=x.id||'loan:'+loan.id+':installment:'+index;
        if(ids.has(id)||!validDate(dueDate)||!int(amount)||dueDate>through||dueDate<s.metadata.cutoffDate||['paid','cancelled','archived'].includes(x.status))continue;
        a.push({...x,id,dueDate,amount,loanId:loan.id,name:loan.name+' · cuota',essential:true,automatic:x.automatic??loan.automatic,
            collectionMode:x.collectionMode??loan.collectionMode,salarySourceId:x.salarySourceId??loan.salarySourceId,salaryOccurrenceId:x.salaryOccurrenceId??loan.salaryOccurrenceId,salaryPayoutId:x.salaryPayoutId??loan.salaryPayoutId,salaryIncomeInstitution:x.salaryIncomeInstitution??loan.salaryIncomeInstitution});
        ids.add(id);
    }
}
for(let m=s.metadata.cutoffDate.slice(0,7);m<=through.slice(0,7);m=nextMonth(m)){for(const r of s.recurringExpenses){if(['cancelled','paused','archived'].includes(r.status)||m<r.startMonth||r.endMonth&&m>r.endMonth)continue;const id=r.id+':'+m;if(ids.has(id)||s.obligations.some(o=>o.sourceId===r.id&&(o.occurrenceMonth??o.dueDate?.slice(0,7))===m))continue; a.push({...r,id,sourceId:r.id,occurrenceMonth:m,dueDate:monthDate(m,r.day||14),dueDateEstimated:!r.day,status:'pending',essential:r.protected});ids.add(id)}}a.push(...subscriptionObligations(s,through,ids),...healthEntries(s,through,maximum));for(const parent of a.filter(o=>o.repaymentPlan)){let plan=parent.repaymentPlan,remaining=left(s,parent);for(let m=plan.startMonth;m<=through.slice(0,7)&&remaining>0;m=nextMonth(m)){let date=monthDate(m,plan.day),id=parent.id+':'+m;let already=paid(s,id);
const override=s.obligations.find(o=>o.id===id);
if(override){
    if(!['cancelled','paid','archived'].includes(override.status))remaining-=Math.max(0,override.amount-already);
    continue;
}
let amount=Math.min(plan.monthlyAmount,remaining+already);if(amount>already){a.push({id,name:parent.name+' · entrega mensual',amount,dueDate:date,kind:'repayment',essential:true,priority:'high',status:'pending',sourceId:parent.id,parentObligationId:parent.id});remaining-=amount-already}}}return [...a.map(o=>({...o,remaining:o.minimumOf?Math.min(left(s,o),left(s,a.find(x=>x.id===o.minimumOf)||o)):left(s,o)})).map(o=>{let c=s.cards.find(c=>c.id===o.id);if(c)return {...o,remaining:C.cardLedger(s,c).oldDebt};if(o.minimumOf){let c=s.cards.find(c=>c.id===o.minimumOf);if(c){
    const statement=c.statements?.find(st=>st.dueDate===o.dueDate);
    const minimum=C.minimumStatus(s,c,statement);
    const remaining=minimum.amount==null
        ? o.dueDate<s.metadata.cutoffDate?0:Math.min(o.remaining,C.cardLedger(s,c).oldDebt)
        : Math.min(o.remaining,minimum.amount);
    return {...o,remaining,minimumUnverified:minimum.amount==null||minimum.reconcile};
}}return o}),...C.cardObligations(s)].filter(o=>o.remaining>0)}
export function lastBusinessDay(month,holidays=[]) {
    let date=monthDate(month,31);
    while ([0,6].includes(new Date(date+'T12:00:00Z').getUTCDay()) || holidays.includes(date)) date=addDays(date,-1);
    return date;
}

const incomeName=value=>String(value??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toLowerCase();
export const recurringIncomeConcepts=Object.freeze({
    'ips-anticipo':'Anticipo IPS','ips-saldo':'Saldo IPS',
    'mspbs-vinculo-1':'MSPBS vínculo 1','mspbs-vinculo-2':'MSPBS vínculo 2','mspbs-vinculo-3':'MSPBS vínculo 3',
    'guardias-privadas':'Guardias privadas'
});
const incomeWords=value=>incomeName(value).replace(/[^a-z0-9]+/g,' ').trim();
const specialIncome=row=>row.independentConfirmed||row.extraordinary||['extraordinary','bonus'].includes(row.kind)
    ||/\baguinaldo[s]?\b/.test(incomeWords(row.name||row.id));
export const recurringIncomeId=(concept,month)=>'income:'+concept+':'+month;
const monthlyIncomeAliases=(concept,month)=>[
    concept, ...({'ips-anticipo':['anticipo-ips'],'ips-saldo':['saldo-ips'],'guardias-privadas':['guards','guardias']}[concept]||[])
].map(id=>id+':'+month);
export function recurringIncomeConcept(row){
    if(specialIncome(row))return null;
    for(const value of [row.conceptId,row.name,row.id]){
        const label=incomeWords(value);
        if(/^(anticipo ips|ips anticipo(?: ips)?)$/.test(label))return 'ips-anticipo';
        if(/^(saldo ips|ips saldo(?: ips)?)$/.test(label))return 'ips-saldo';
        const link=/^mspbs (?:vinculo )?([123])$/.exec(label);
        if(link)return 'mspbs-vinculo-'+link[1];
        if(/^guardias(?: guardias)?(?: privadas)?$/.test(label))return 'guardias-privadas';
    }
    return null;
}
export function recurringPayoutConcept(source,payout,index){
    if(specialIncome(source))return null;
    const direct=recurringIncomeConcept(payout)||recurringIncomeConcept(source);
    if(direct)return direct;
    const group=[source.name,source.id].map(incomeWords);
    if(group.includes('ips')){
        const label=incomeWords(payout.name||payout.id);
        if(['anticipo','saldo'].includes(label))return 'ips-'+label;
        // Old IPS configurations stored the advance and balance as two successive payouts.
        if(source.payouts.length===2)return ['ips-anticipo','ips-saldo'][index];
    }
    if(group.includes('mspbs')){
        const link=/^(?:vinculo )?([123])$/.exec(incomeWords(payout.name||payout.id));
        if(link)return 'mspbs-vinculo-'+link[1];
    }
    return null;
}

export function migrateIncomeIdentity(s){
    // Persist recovered identities, retaining the original IDs and the bank ledger.
    for(const source of s.incomes.fixed)for(const [index,payout] of (source.payouts||[]).entries()){
        const concept=recurringPayoutConcept(source,payout,index);
        if(concept)payout.conceptId??=concept;
    }
    for(const row of s.incomes.scheduled){
        const concept=recurringIncomeConcept(row),month=row.occurrenceMonth||row.period||row.date?.slice(0,7);
        if(concept&&validMonth(month))row.conceptId??=concept;
    }
    return s;
}

export function incomes(s,d,through,{includePending=false,includeSettled=false,scenario='base'}={}) {
    const data=s.incomes, occurrences=[], claimed=new Set(), blocked=new Map();
    const defaults=data.defaultAccountTargets||{}, targets=data.accountTargets||{};
    const reconciled=data.occurrenceAliases||{};
    const earliest=includePending?s.metadata.cutoffDate.slice(0,7):d.slice(0,7);
    const relevantSchedules=data.scheduled.filter(i=>!i.date||i.date>=d||includePending);
    const start=relevantSchedules.reduce((first,i)=>{
        const month=i.occurrenceMonth||i.period;
        return validMonth(month)&&month<first&&month>=s.metadata.cutoffDate.slice(0,7)?month:first;
    },earliest);
    function append(base){
        if(base.conceptId)base.aliases=[...new Set([...base.aliases,...monthlyIncomeAliases(base.conceptId,base.occurrenceMonth)])];
        const previous=occurrences.find(o=>o.id===base.id);
        if(!previous){occurrences.push(base);return;}
        const hasPositive=a=>a.amount>0||a.invoicedAmount!=null;
        const onePlaceholder=hasPositive(base)!==hasPositive(previous);
        const preferred=onePlaceholder?(hasPositive(base)?base:previous):base.rank>previous.rank?base:previous;
        const conflict=hasPositive(base)&&hasPositive(previous)&&base.rank===previous.rank&&[base.amount,base.date,base.accountId].some((value,index)=>
            value!==[previous.amount,previous.date,previous.accountId][index]);
        const secondary=preferred===base?previous:base;
        Object.assign(previous,{...preferred,accountId:preferred.accountId??secondary.accountId,
            institution:preferred.institution??secondary.institution,origins:[...previous.origins,...base.origins],
            aliases:[...new Set([...previous.aliases,...base.aliases])],configurationReview:previous.configurationReview||conflict});
    }
    for(let month=start;month<=through.slice(0,7);month=nextMonth(month)){
        for(const fixed of data.fixed){
            if(fixed.status==='cancelled'||fixed.startMonth>month||fixed.endMonth&&fixed.endMonth<month)continue;
            for(const [index,payout] of (fixed.payouts||[]).entries()){
                if(!Number.isInteger(payout.day)||payout.day<1||payout.day>31||!int(payout.amount))continue;
                const date=monthDate(month,payout.day), key=payout.id??index;
                const legacyId=fixed.id+':'+month+':'+index;
                const previousId=payout.id!=null?fixed.id+':'+month+':payout:'+payout.id:legacyId;
                const concept=recurringPayoutConcept(fixed,payout,index);
                const historical=!concept&&(s.transactions.some(t=>[legacyId,previousId].includes(t.incomeId))
                    ||data.scheduled.some(i=>i.id===previousId||i.id===legacyId));
                if(!concept&&!historical)continue;
                append({id:concept?recurringIncomeId(concept,month):previousId,conceptId:concept,
                    aliases:[legacyId,previousId],origins:[{sourceId:fixed.id,payoutId:key,payoutIndex:index}],
                    rank:recurringIncomeConcept(fixed)===concept?2:1,sourceId:fixed.id,payoutId:key,payoutIndex:index,
                    occurrenceMonth:month,institution:fixed.institution||fixed.salaryIncomeInstitution||
                        (concept?.startsWith('ips-')?'IPS':concept?.startsWith('mspbs-')?'MSPBS':undefined),
                    name:concept?recurringIncomeConcepts[concept]:fixed.name,legacyName:fixed.name,
                    amount:payout.amount,date,accountId:payout.accountId??defaults[fixed.id]??fixed.accountId,
                    confidence:'usual',configurationReview:historical});
            }
        }
        const v=data.variableRecurring;
        const usual=v?.targetEstimate??(typeof v?.target==='number'?v.target:undefined)??v?.floorEstimate;
        if(v&&(usual!=null||v.monthlyInvoices?.[month]!=null)){
            const invoice=v.monthlyInvoices?.[month];
            const extra=typeof invoice==='number'?{invoicedAmount:invoice}:invoice?{...invoice,invoicedAmount:invoice.invoicedAmount??invoice.invoiced??invoice.amount}:{};
            const sourceId=v.id||'guards', conceptId='guardias-privadas';
            append({...extra,id:recurringIncomeId(conceptId,month),conceptId,rank:3,
                aliases:['guards:'+month,sourceId+':'+month],origins:[{sourceId,payoutId:0,payoutIndex:0}],
                sourceId,payoutId:0,payoutIndex:0,occurrenceMonth:month,name:recurringIncomeConcepts[conceptId],legacyName:v.name||'Guardias',
                amount:{conservative:v.floorEstimate??0,custom:v.customEstimate,optimistic:v.optimisticEstimate}[scenario]??usual??0,
                accountId:extra.accountId??defaults[sourceId]??v.accountId,confidence:'estimate',
                date:extra.date||lastBusinessDay(month,s.planning?.holidays||[])});
        }
    }
    // A dated manual record can define this month's occurrence before a recurring source is configured.
    for(const entry of relevantSchedules){
        const concept=recurringIncomeConcept(entry),month=entry.occurrenceMonth||entry.period||entry.date?.slice(0,7);
        if(!concept||!validMonth(month)||month<start||month>through.slice(0,7))continue;
        const id=recurringIncomeId(concept,month);
        if(!occurrences.some(o=>o.id===id))append({id,conceptId:concept,aliases:[],origins:[],rank:0,
            sourceId:entry.sourceId,payoutId:entry.payoutId,occurrenceMonth:month,name:recurringIncomeConcepts[concept],
            amount:entry.amount,date:entry.date,accountId:entry.accountId});
    }
    const byCanonical=new Map(), pending=[];
    for(const entry of data.scheduled){
        const explicit=reconciled[entry.id]||entry.canonicalIncomeId||entry.occurrenceId;
        const source=entry.sourceId||entry.seriesId||entry.incomeSourceId;
        const period=entry.occurrenceMonth||entry.period||entry.date?.slice(0,7);
        const concept=recurringIncomeConcept(entry);
        const byId=id=>occurrences.filter(o=>id&&[o.id,...o.aliases].includes(id));
        let candidates=specialIncome(entry)?[]:byId(explicit||entry.id);
        if(!explicit&&!candidates.length&&!specialIncome(entry)){
            if(concept)candidates=occurrences.filter(o=>o.conceptId===concept&&o.occurrenceMonth===period);
            else if(source)candidates=occurrences.filter(o=>period===o.occurrenceMonth&&o.origins.some(origin=>
                source===origin.sourceId&&(entry.payoutId!=null?String(entry.payoutId)===String(origin.payoutId):
                    entry.payoutIndex==null||entry.payoutIndex===origin.payoutIndex)));
            else if(['ips','mspbs'].includes(incomeWords(entry.name)))
                candidates=occurrences.filter(o=>o.occurrenceMonth===period&&o.conceptId?.startsWith(incomeWords(entry.name)+'-'));
        }
        const unnamedGroup=!concept&&!source&&!explicit&&!specialIncome(entry)&&['ips','mspbs'].includes(incomeWords(entry.name))
            &&!byId(entry.id).length&&entry.status!=='cancelled';
        if(candidates.length===1&&!unnamedGroup){
            const id=candidates[0].id;
            const matches=byCanonical.get(id)||[];
            matches.push(entry);byCanonical.set(id,matches);claimed.add(entry.id);
        }else if(candidates.length>1||unnamedGroup){
            pending.push({...entry,review:'Elegí el desembolso de esta fuente'});
            for(const o of candidates)blocked.set(o.id,'Hay una previsión de esta fuente sin desembolso identificado');
            claimed.add(entry.id);
        }else if(explicit&&!specialIncome(entry)&&period>=start&&period<=through.slice(0,7)&&entry.status!=='cancelled'){
            pending.push({...entry,review:'La ocurrencia vinculada no está disponible en este periodo'});
            claimed.add(entry.id);
        }else if(!entry.independent&&!source&&entry.status!=='cancelled'&&entry.name){
            // Similarity is a review hint only. It does not establish an identity.
            const institution=entry.institution||entry.salaryIncomeInstitution;
            const similar=occurrences.filter(o=>o.occurrenceMonth===period&&
                ([o.name,o.legacyName].some(name=>incomeName(name)===incomeName(entry.name))||institution&&incomeName(o.institution)===incomeName(institution)));
            if(similar.length){
                pending.push({...entry,review:'Confirmá si es un ingreso independiente o si ya está previsto en la fuente'});
                claimed.add(entry.id);
            }
        }
    }
    function consolidate(base){
        const matches=byCanonical.get(base.id)||[];
        const activeMatches=matches.filter(o=>o.status!=='cancelled');
        const isPlaceholder=o=>base.conceptId&&o.amount===0&&o.invoicedAmount==null
            &&o.monthlyEstimateConfirmed!==true;
        const hasEstimate=base.amount>0||activeMatches.some(o=>o.amount>0||o.invoicedAmount!=null);
        const usable=hasEstimate?activeMatches.filter(o=>!isPlaceholder(o)):activeMatches;
        const invoice=usable.findLast(o=>o.invoicedAmount!=null);
        const received=usable.findLast(o=>o.status==='received');
        const primary=invoice||received||usable.at(-1)||(activeMatches.length?null:
            matches.findLast(o=>!o.cancelledDuplicate)||(!base.rank?matches.at(-1):null));
        const conflicting=values=>new Set(values.filter(value=>value!=null)).size>1;
        const invoiceValues=[base.invoicedAmount,...usable.map(o=>o.invoicedAmount)];
        const conflict=conflicting(invoiceValues)||(!invoiceValues.some(v=>v!=null)&&conflicting(usable.map(o=>o.amount)))
            ||conflicting(usable.map(o=>o.date))||conflicting(usable.map(o=>o.accountId));
        const review=blocked.get(base.id)||(conflict?'Hay previsiones incompatibles que comparten esta ocurrencia':
            base.configurationReview&&(!primary||!base.conceptId)?'Revisá la configuración de la fuente heredada':null);
        const applicable=(data.salaryChanges||[]).filter(c=>base.date&&c.date<=base.date&&base.origins.some(o=>
            c.targetIncomeId===o.sourceId&&(c.payoutId!=null?String(c.payoutId)===String(o.payoutId):o.payoutIndex===0)));
        const latest=status=>applicable.filter(c=>c.status===status).sort((a,b)=>a.date.localeCompare(b.date)).at(-1);
        const confirmed=latest('confirmed'),planned=latest('planned');
        const allowPlanned=scenario==='optimistic'||scenario==='custom'&&s.planning?.incomeScenario?.includePlannedRaises===true;
        const change=allowPlanned&&planned&&(!confirmed||planned.date>=confirmed.date)?planned:confirmed;
        const placeholder=!primary&&activeMatches.length===1&&isPlaceholder(activeMatches[0])?activeMatches[0]:null;
        const item={...base,amount:base.amount+(change?.netDelta||0),...primary};
        if(placeholder?.date)item.date=placeholder.date;
        if(received)item.status='received';
        if(primary?.invoicedAmount==null&&base.invoicedAmount!=null){
            item.invoicedAmount=base.invoicedAmount;
            if(!primary?.date)item.date=base.date;
        }
        const aliases=[...new Set([base.id,...base.aliases,...matches.flatMap(m=>[m.id,...(m.aliases||[])])].filter(Boolean))];
        const targetKey=[base.id,item.id,...aliases].find(id=>Object.hasOwn(targets,id));
        return {...item,id:base.conceptId?base.id:item.id,name:base.conceptId?base.name:item.name,
            canonicalId:base.id,conceptId:base.conceptId,sourceId:base.sourceId,payoutId:base.payoutId,occurrenceMonth:base.occurrenceMonth,
            institution:base.institution,origins:base.origins,aliases,review,
            accountId:targetKey==null?primary?.accountId??usable.findLast(o=>o.accountId!=null)?.accountId??placeholder?.accountId??base.accountId:targets[targetKey],accountOverride:targetKey!=null};
    }
    const rows=occurrences.map(consolidate).concat(pending,data.scheduled.filter(i=>!claimed.has(i.id)).map(i=>{
        const source=i.sourceId||i.seriesId||i.incomeSourceId;
        return !specialIncome(i)&&data.fixed.some(f=>f.id===source)
            ?{...i,review:'Identificá el concepto de la fuente heredada'}:i;
    }));
    // Keep each receipt attached to exactly one occurrence. Aliases are never used to change the real ledger.
    const owners=new Map(), ambiguous=new Set();
    for(const i of rows)for(const alias of new Set([i.id,...(i.aliases||[])])){
        if(owners.has(alias)&&owners.get(alias)!==i){ambiguous.add(i);ambiguous.add(owners.get(alias));}
        else owners.set(alias,i);
    }
    const received=new Map();
    for(const t of active(s))if(t.type==='income'&&t.incomeId){
        const owner=owners.get(t.incomeId);
        if(owner&&!ambiguous.has(owner))received.set(owner,[...(received.get(owner)||[]),t]);
    }
    return rows.map(i=>{
        const amount=i.invoicedAmount??i.amount, receipts=received.get(i)||[], collected=receipts.reduce((n,t)=>n+t.amount,0);
        const review=i.review||(ambiguous.has(i)?'Un identificador de cobro apunta a dos previsiones':i.status==='received'&&amount>0&&!receipts.length?'Cobro marcado como recibido sin movimiento vinculado':null);
        const remaining=['cancelled','received'].includes(i.status)?0:Math.max(0,amount-collected);
        return {...i,amount,estimatedAmount:i.amount,collected,receiptIds:receipts.map(t=>t.id),remaining,
            review,accountId:i.accountOverride?i.accountId:Object.hasOwn(targets,i.id)?targets[i.id]:i.accountId??defaults[i.sourceId],
            state:review?'review':i.status==='cancelled'?'cancelled':i.status==='received'||collected>=amount&&collected>0?'received':
                collected?'partial':i.invoicedAmount!=null?'invoiced':'estimated'};
    }).filter(i=>(includeSettled||!i.review&&i.remaining>0)&&(!i.optional&&!i.extraordinary||i.enabled===true)
        && !(Array.isArray(s.planning?.excludeIncomeScenarios)&&s.planning.excludeIncomeScenarios.includes(i.scenarioId||i.id))
        &&(includePending?!i.date||i.date<=through:i.date>=d&&i.date<=through))
        .sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));
}

export function budgetView(s,d){
    const month=d.slice(0,7), groups=new Map(), rows=[];
    for(const b of s.budgets){
        if(b.componentOf||b.overlapReview)continue;
        const key=b.seriesId||b.id;
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push(b);
    }
    for(const [key,series] of groups){
        const b=series.filter(x=>x.period===month||x.period<month&&!x.oneOff&&!x.monthOverride)
            .sort((a,b)=>b.period.localeCompare(a.period))[0];
        if(!b||budgetArchived(s,b,month)||b.startMonth>month||b.endMonth&&b.endMonth<month)continue;
        const current=b.period===month;
        let amount=current&&(!b.protectUntil||d<=b.protectUntil)?b.amount:b.monthlyAmount??b.amount;
        const ideal=current?b.idealAmount??b.min??amount:b.monthlyAmount??b.idealAmount??amount;
        const row={...b,seriesId:key,id:current?b.id:key+':'+month,period:month,amount:ideal,idealAmount:ideal,
            maxAmount:Math.max(ideal,current?b.maxAmount??b.monthlyMax??b.max??ideal:b.monthlyMax??b.maxAmount??b.max??ideal),spent:current?b.spent||0:0,
            protectUntil:current?b.protectUntil:monthDate(month,b.reserveDay||31)};
        if(current&&b.remainingPlanAsOf&&d>=b.remainingPlanAsOf&&b.remainingIdeal!=null){
            const baseline=b.spentAtPlan??b.spent??0;
            row.amount=row.idealAmount=baseline+b.remainingIdeal;
            row.maxAmount=baseline+(b.remainingMax??b.remainingIdeal);
        }
        if(!current){delete row.componentCategories;delete row.archived;}
        rows.push(row);
    }
    const savings=s.planning?.savings;
    if(savings?.startMonth<=month && savings.active!==false && !savings.pausedMonths?.includes(month)
        && !rows.some(b=>b.seriesId===(savings.budgetId||'savings'))){
        const amount=savings.monthlyOverrides?.[month]??savings.monthlyAmount??savings.amount;
        if(int(amount)&&amount>0)rows.push({id:'savings:'+month,seriesId:'savings',name:'Ahorro mensual',period:month,amount,
            idealAmount:amount,maxAmount:amount,accountId:savings.accountId,protected:true,kind:'savings'});
    }
    return rows;
}
function goalCommitments(s,through){
    return s.goals.filter(g=>!['completed','archived','paused','cancelled'].includes(g.status)&&!g.obligationId)
        .flatMap(g=>{
            const entries=g.paymentPlan?.length?g.paymentPlan:[{date:g.targetDate,amount:g.agreedTotal??g.amount}];
            const expenses=s.transactions.filter(t=>!t.voided&&!t.historical&&t.type==='expense'&&t.goalId===g.id&&t.cardAction!=='payment');
            return entries.filter(m=>m.date&&m.date<=through&&m.amount>0).map(m=>{
                const merchant=expenses.filter(t=>!m.id||t.milestoneId===m.id).reduce((n,t)=>n+(t.merchantPaid??t.amount),0);
                return {id:'goal-plan:'+(m.id||g.id),goalId:g.id,milestoneId:m.id,kind:'goal_plan',
                    name:m.name||g.name,dueDate:m.date,remaining:Math.max(0,m.amount-merchant),essential:true,accountId:m.accountId||g.accountId,
                    status:'pending'};
            }).filter(o=>o.remaining);
        });
}

function coverWithReserves(s,entries,reserves){
    const held=new Map(reserves.map(r=>{
        const c=s.cards.find(c=>c.id===r.targetId);
        return [r.targetId,c?Math.min(effectiveReserve(s,r),C.cardLedger(s,c).oldDebt):effectiveReserve(s,r)];
    }));
    function consume(amount,targets){
        let rest=amount;
        for(const id of new Set(targets.filter(Boolean))){
            const available=held.get(id)||0,used=Math.min(available,rest);
            if(used){held.set(id,available-used);rest-=used;}
        }
        return amount-rest;
    }
    const covered=new Map();
    for(const [index,entry] of entries.entries()){
        const goal=s.goals.find(g=>g.id===entry.goalId);
        covered.set(index,consume(entry.amount,[entry.targetId,entry.milestoneId,goal?.obligationId,entry.goalId]));
    }
    return {held,covered};
}

export function dailyReplanPosition(s,d){
    const plans=s.planning?.dailyReplans||[];
    const plan=plans.findLast(p=>p.asOf<=d);
    if(!plan||d>plan.through)return null;
    const aliases=new Set([plan.incomeId,...(plan.incomeAliases||[])].filter(Boolean));
    // A receipt imported under another historical identifier still closes this window.
    if(plan.incomeId){
        const occurrence=incomes(s,plan.asOf,addDays(plan.through,1),{includePending:true,includeSettled:true})
            .find(i=>aliases.has(i.id)||i.aliases?.some(id=>aliases.has(id)));
        const receiptIds=new Set([...(plan.incomeReceipts||[])]);
        if(active(s).some(t=>t.type==='income'&&t.date>=plan.asOf&&t.date<=d&&!receiptIds.has(t.id)
            &&(aliases.has(t.incomeId)||occurrence?.receiptIds.includes(t.id))))return null;
    }
    let consumption=0;
    for(let month=plan.asOf.slice(0,7);month<=d.slice(0,7);month=nextMonth(month)){
        const until=month===d.slice(0,7)?d:monthDate(month,31);
        consumption+=dailyPostings(s,budgetView(s,until),until,dailyPlan(s,until))
            .filter(t=>t.date>=plan.asOf).reduce((n,t)=>n+t.amount,0);
    }
    consumption=Math.max(0,consumption-plan.baselineMovements.reduce((n,t)=>n+t.amount,0));
    return {plan,consumed:consumption,ideal:plan.ideal-consumption,max:plan.max-consumption};
}

function dailyProvisions(s,d,entries,budgets,replan){
    const joint=jointBudgetBalance(s,budgets,d);
    if(!joint&&!replan)return entries;
    const daily=budgets.filter(isDaily);
    const included=new Set(daily.filter(b=>!Array.isArray(joint?.plan.budgetIds)||joint.plan.budgetIds.includes(b.id)).map(b=>b.id));
    let remaining=Math.max(0,replan?.ideal??(joint.review?joint.plan.ideal:joint.ideal));
    const planned=entries.filter(p=>!included.has(p.targetId));
    for(const row of entries.filter(p=>included.has(p.targetId))){
        const amount=Math.min(row.amount,remaining);
        remaining-=amount;
        planned.push({...row,amount,daily:true});
    }
    planned.push({targetId:'daily-joint:'+d.slice(0,7),amount:remaining,daily:true});
    return planned;
}

const committedObligation=o=>o.essential||o.loanId||o.collectionMode==='salary_withheld_at_credit';
const loanDebitDate=o=>(o.loanId||o.collectionMode==='salary_withheld_at_credit')&&validDate(o.expectedDebitDate)?o.expectedDebitDate:null;
export function salaryDebitOptions(s,date){
    const through=addDays(date,45);
    return obligations(s,through).filter(o=>o.kind!=='card_cycle'&&!s.cards.some(c=>c.id===o.id||c.id===o.minimumOf)
        &&(o.loanId||o.collectionMode==='salary_withheld_at_credit'
            ?!o.dueDate||o.dueDate<=through
            :o.automatic&&o.dueDate?.slice(0,7)===date.slice(0,7)&&!paid(s,o.id)));
}

export function salaryBreakdown(s,rows){
    const real=active(s);
    return new Map(rows.map(i=>{
        const receiptIds=new Set(i.receiptIds),batches=new Set(real.filter(t=>receiptIds.has(t.id)&&t.salaryBatchId).map(t=>t.salaryBatchId));
        const paid=real.filter(t=>t.type==='expense'&&batches.has(t.salaryBatchId)).reduce((n,t)=>n+t.amount,0);
        return [i.id,{paid,credited:i.collected-paid}];
    }));
}

export function projectionReviews(s,d,through,{scenario='base'}={}){
    const results=[];
    const rows=incomes(s,d,through,{includePending:true,includeSettled:true,scenario});
    const open=obligations(s,through);
    for(const i of rows.filter(i=>i.review||i.remaining&&(!i.date||i.date<d&&i.date>=d.slice(0,7)+'-01')))
        results.push({id:i.id,kind:'income',name:i.name,reason:i.review||(i.date?'Cobro vencido sin conciliar':'Falta fecha de cobro')});
    for(const o of open){
        if(o.kind==='card_cycle'&&(!o.dueDate||o.dueDate<=through)&&o.verificationStatus==='estimated')
            results.push({id:o.id,kind:'card',name:o.name,reason:'Vencimiento estimado, confirmá el extracto'});
        else if(committedObligation(o)&&!o.dueDate)
            results.push({id:o.id,kind:'obligation',name:o.name,reason:'Falta vencimiento de una obligación'});
    }
    const duplicates=possibleDuplicateMovements(s);
    if(duplicates.length)results.push({id:'transaction-duplicates',kind:'movement',name:'Movimientos por conciliar',
        reason:duplicates.some(p=>p.incomeId)?'Hay posibles cobros duplicados. Abrí Revisar en Ingresos previstos.':
            'Hay coincidencias en el libro. Revisá los pares en Movimientos.'});
    for(const card of s.cards){
        const ledger=C.cardLedger(s,card);
        if(card.currentDebt==null||ledger.buckets.some(b=>b.opening&&b.amount&&!b.due))
            results.push({id:card.id,kind:'card',name:card.name,reason:'Saldo de apertura o fecha de liquidación por conciliar'});
    }
    return results;
}

export function cardFundingPlans(s,d,{scenario='base'}={}){
    const selected=s.cards.filter(c=>c.fundingIncomeId);
    if(!selected.length&&!s.obligations.some(o=>o.fundingIncomeId))return [];
    const income=incomes(s,addDays(d,1),addDays(d,366),{scenario});
    const obligationsForFunding=obligations(s,addDays(d,366));
    const room=new Map(income.map(i=>{
        const due=obligationsForFunding.filter(o=>committedObligation(o)&&o.kind!=='card_cycle'
            &&!o.fundingIncomeId&&o.accountId&&o.accountId===i.accountId&&o.dueDate?.slice(0,7)===i.date.slice(0,7)).reduce((n,o)=>n+o.remaining,0);
        return [i.id,Math.max(0,i.remaining-due)];
    }));
    const cycles=C.cardObligations(s);
    const pending=selected.flatMap(card=>{
        const ledger=C.cardLedger(s,card);
        const old=ledger.buckets.find(b=>b.opening);
        const opening=old?.amount?[{id:card.id,dueDate:old.due,remaining:old.amount,financedAmount:0,opening:true}]:[];
        return [...opening,...cycles.filter(o=>o.cardId===card.id)].map(o=>({card,o,income:income.find(i=>[i.id,...(i.aliases||[])].includes(card.fundingIncomeId))}));
    });
    for(const o of obligationsForFunding){
        if(o.fundingIncomeId&&!o.cardId&&!s.cards.some(c=>c.id===o.id)&&o.collectionMode!=='salary_withheld_at_credit')
            pending.push({o,income:income.find(i=>[i.id,...(i.aliases||[])].includes(o.fundingIncomeId))});
    }
    return pending.sort((a,b)=>(a.o.dueDate||'9999').localeCompare(b.o.dueDate||'9999')).map(({card,o,income:source})=>{
        const due=o.dueDate;
        const explicit=o.opening||!card?reserved(s,o.id):0;
        const essentialOpening=o.opening&&obligationsForFunding.some(x=>x.id===card?.id&&x.essential);
        const eligible=!!(source&&due&&source.date<=due&&!explicit&&!essentialOpening);
        const allocated=eligible?Math.min(o.remaining,room.get(source.id)||0):0;
        if(allocated)room.set(source.id,room.get(source.id)-allocated);
        // Allocate ordinary revolving debt before portions already dated in the financing schedule.
        const immediate=Math.min(o.remaining-(o.financedAmount||0),allocated);
        return {id:o.id,cardId:card?.id,name:card?.name||o.name,due,amount:o.remaining,allocated,opening:!!o.opening,
            immediate,installments:allocated-immediate,date:source?.date||null,source:source?.name||'Ingreso por confirmar',
            risk:!source?'Cobro sin fecha o pendiente de confirmar':!due?'Vencimiento por confirmar':
                source.date>due?'El ingreso es posterior al vencimiento':!eligible?'Conserva la protección existente':
                allocated<o.remaining?'El ingreso previsto solo cubre parte de la deuda':
                (card?.settlementAccountId||o.accountId)&&source.accountId&&(card?.settlementAccountId||o.accountId)!==source.accountId?'Requiere acreditar el ingreso y transferirlo a la cuenta de pago':'Sujeto a acreditación en fecha'};
    });
}

export function overview(s,d=today(),{horizon,replan=dailyReplanPosition(s,d)}={}){
    d=d<s.metadata.cutoffDate?s.metadata.cutoffDate:d;
    const future=incomes(s,d,addDays(d,62)),next=future[0],nextLater=future.find(i=>i.date>d);
    const h=horizon??(nextLater?addDays(nextLater.date,-1):addDays(d,30));
    const obs=obligations(s,h), existing=new Set(obs.map(o=>o.id));
    if(s.loans.some(l=>Array.isArray(l.paymentSchedule)&&l.paymentSchedule.some(p=>p.expectedDebitDate&&p.expectedDebitDate<=h&&(p.dueDate||p.date)>h))){
        for(const o of obligations(s,addDays(h,31))){
            const debit=loanDebitDate(o);
            if(debit&&debit<=h&&!existing.has(o.id))obs.push(o);
        }
    }
    const bs=budgetView(s,d);
    const plannedDebts=cardFundingPlans(s,d);
    const cardOpenings=s.cards.map(card=>{
        const opening=C.cardLedger(s,card).buckets.find(b=>b.opening&&b.amount&&b.due&&b.due<=h);
        return opening?{id:card.id,amount:opening.amount}:null;
    }).filter(Boolean);
    const openingCovered=new Set(cardOpenings.map(o=>o.id));
    const essentials=obs.filter(o=>!openingCovered.has(o.minimumOf)
        &&(committedObligation(o)||o.fundingIncomeId)&&(o.dueDate&&o.dueDate<=h||loanDebitDate(o)&&loanDebitDate(o)<=h));
    const goals=goalCommitments(s,h);
    const openingEarly=cardOpenings.filter(p=>!essentials.some(o=>o.id===p.id));
    const commitments=[...essentials,...goals].reduce((n,o)=>n+o.remaining,0)+openingEarly.reduce((n,p)=>n+p.amount,0);
    const budgets=bs.filter(b=>b.protected&&(!b.protectUntil||b.protectUntil<=h||!b.reserveAtEnd));
    const provisions=dailyProvisions(s,d,budgets.map(b=>({targetId:b.id,amount:Math.max(0,budgetLeft(s,b)-essentials.filter(o=>o.budgetId===b.id).reduce((n,o)=>n+o.remaining,0))})),bs,replan);
    const budgetReserve=provisions.reduce((n,b)=>n+b.amount,0);
    const dailyBudgetReserve=provisions.filter(p=>p.daily||(!dailyPlan(s,d)&&budgets.some(b=>b.id===p.targetId&&isDaily(b)))).reduce((n,b)=>n+b.amount,0);
    const coverage=[...provisions,...essentials.flatMap(o=>o.allocations?.length?o.allocations:
        [{...o,targetId:o.id,amount:o.remaining}]),...goals.map(o=>({...o,amount:o.remaining})),...openingEarly.map(p=>({targetId:p.id,amount:p.amount}))];
    const reserves=s.reserves.filter(r=>!r.released&&!r.targetId.startsWith('card-cycle:')&&!archivedBudgetTarget(s,r.targetId,d.slice(0,7)));
    const virtual=[...coverWithReserves(s,coverage,reserves).held.values()].reduce((n,v)=>n+v,0);
    const cards=C.cardMetrics(s),cardDebt=cards.newDebt;
    const immediate=cards.cards.reduce((n,c)=>n+c.newDebt-c.installmentDebt,0);
    const cardDue=essentials.filter(o=>o.kind==='card_cycle').reduce((n,o)=>n+o.remaining-(o.financedAmount||0),0);
    const deferred=plannedDebts.filter(p=>p.cardId&&!p.opening&&p.date>h).reduce((n,p)=>n+p.immediate,0);
    const cardReserve=Math.max(0,immediate-cardDue-deferred),cash=balance(s);
    const raw=cash-commitments-budgetReserve-virtual-cardReserve-(s.settings.safetyBuffer||0);
    return {date:d,horizon:h,next,obs,essentials,budgets:bs,commitments,budgetReserve,dailyBudgetReserve,virtual,cardReserve,cardDebt,
        plannedDebts,openingEarly,cardUnbacked:Math.min(cardDebt,Math.max(0,-raw)),raw,safe:Math.max(0,raw),balance:cash};
}
export function addMovement(s, input) {
    const t = {...input, id: input.id ?? uid()};
    if(!t.createdAt&&!input.id)t.createdAt=new Date().toISOString();
    if (!int(t.amount) || !t.amount) throw Error('Importe positivo requerido');
    if (!validId(t.id) || s.transactions.some(x => x.id === t.id)) throw Error('El movimiento ya existe o su ID es inválido');
    if (!validDate(t.date) || t.date < s.metadata.cutoffDate) throw Error('Fecha inválida o anterior al corte');

    if (t.cardAction === 'purchase') {
        s.transactions.push({...C.preparePurchase(s, t), historical: false});
        return s;
    }

    const cardRefund = t.cardAction === 'refund';
    if (cardRefund || t.promoAction === 'refund') {
        const purchase = s.transactions.find(x => x.id === t.purchaseId && !x.voided && !x.historical);
        const matches = cardRefund
            ? purchase?.cardAction === 'purchase' && purchase.cardId === t.cardId
            : purchase?.type === 'expense' && !purchase.cardId && purchase.affectsBalance!==false
                && (t.debitCardId ? purchase.debitCardId===t.debitCardId : purchase.promoAction==='purchase');
        if (!matches || t.date < purchase.date || t.type !== 'income'
            || (t.refundDestination !== 'bank' && !(cardRefund && t.refundDestination === 'card'))) {
            throw Error('Compra y destino válidos requeridos para el reintegro');
        }
        const already = s.transactions.filter(x => !x.voided && !x.historical && x.purchaseId === t.purchaseId
            && (x.cardAction === 'refund' || x.promoAction === 'refund')).reduce((n, x) => n + x.amount, 0);
        if (already + t.amount > purchase.amount) throw Error('Reintegro superior a compra');
        if (t.debitCardId) t.accountId=purchase.accountId;
        if (t.refundDestination === 'card') {
            s.transactions.push({...t, affectsBalance: false, historical: false});
            return s;
        }
    }

    if (!['income', 'expense', 'transfer'].includes(t.type)) throw Error('Tipo de movimiento inválido');
    if (!s.accounts.some(a => a.id === t.accountId)) throw Error('Cuenta requerida');
    if (t.type !== 'income' && t.amount > accountBalance(s, t.accountId)) throw Error('Saldo insuficiente en la cuenta');
    if (t.type === 'transfer' && (!s.accounts.some(a => a.id === t.toAccountId) || t.toAccountId === t.accountId)) {
        throw Error('Cuenta destino inválida');
    }
    if (t.obligationId) {
        const obligation = obligations(s, addDays(t.date, 366 * 6)).find(o => o.id === t.obligationId);
        if (t.type !== 'expense' || !obligation || t.amount > obligation.remaining) {
            throw Error('Pago inválido o superior a obligación pendiente');
        }
        if(obligation.budgetId)t.budgetId=obligation.budgetId;
        if (obligation.subscriptionId) {
            t.subscriptionId = obligation.subscriptionId;
            t.subscriptionPeriod = obligation.subscriptionPeriod;
        }
        if (obligation.parentObligationId) t.parentObligationId = obligation.parentObligationId;
        const card = s.cards.find(c => [obligation.cardId, obligation.id, obligation.parentObligationId].includes(c.id));
        if (card) {
            t.cardId = card.id;
            t.cardAction = 'payment';
        }
    } else if (t.cardAction === 'payment') {
        throw Error('Seleccioná el saldo o ciclo al que corresponde el pago');
    }
    s.transactions.push({...t, historical: false, affectsBalance: true});
    return s;
}

export function canReconcileSalaryReceipt(t){
    return t?.type==='income'&&!t.voided&&!t.historical&&t.affectsBalance!==false
        &&!t.salaryBatchId&&!t.adjustment&&!t.reconciliationOnly&&!t.cardAction&&!t.promoAction;
}

export function recordSalary(s, income, debits) {
    if(!Array.isArray(debits))throw Error('Descuentos inválidos');
    const previous=income.existingMovementId?s.transactions.find(t=>t.id===income.existingMovementId):null;
    if(income.existingMovementId&&(!canReconcileSalaryReceipt(previous)||!debits.length))
        throw Error('Seleccioná una acreditación activa sin conciliar y al menos una cuota');
    const date=previous?.date??income.date, accountId=previous?.accountId??income.accountId;
    const amount=previous?.amount??income.amount;
    if(!validDate(date)||!int(amount))throw Error('Fecha o importe acreditado inválido');
    const rows=incomes(s,date,addDays(date,90),{includePending:true,includeSettled:true});
    const findReceipt=id=>id&&rows.find(i=>i.id===id||i.aliases?.includes(id));
    const priorReceipt=findReceipt(previous?.incomeId);
    const selectedReceipt=findReceipt(income.incomeId);
    if(income.incomeId&&!selectedReceipt)throw Error('El ingreso previsto no está disponible');
    const receipt=selectedReceipt||priorReceipt;
    if(previous?.incomeId&&income.incomeId&&previous.incomeId!==income.incomeId&&(!priorReceipt||priorReceipt!==receipt))
        throw Error('La acreditación ya está vinculada a otro ingreso previsto');
    const incomeId=previous?.incomeId??income.incomeId;
    const allowed=new Map(salaryDebitOptions(s,date).map(o=>[o.id,o]));
    const ids=new Set();
    for(const debit of debits){
        const id=debit.obligationId, obligation=allowed.get(id);
        if(ids.has(id)||!obligation)throw Error('Débito ya registrado o inválido');
        if(!int(debit.amount)||!debit.amount||debit.amount>obligation.remaining)
            throw Error('Pago inválido o superior a obligación pendiente');
        ids.add(id);
    }
    const withheld=debits.reduce((sum,debit)=>sum+debit.amount,0);
    const gross=!previous&&income.amountMode==='gross'?amount:amount+withheld;
    if(withheld>gross)throw Error('Las retenciones superan el ingreso');
    const alreadyCredited=previous&&receipt?.receiptIds.includes(previous.id)?previous.amount:0;
    const missingReceipt=previous&&receipt?.review==='Cobro marcado como recibido sin movimiento vinculado';
    if(receipt&&((receipt.review&&!missingReceipt)||gross>Math.max(0,receipt.amount-receipt.collected+alreadyCredited)))
        throw Error('Revisá el saldo pendiente de esta ocurrencia antes de confirmar el sueldo');
    const next=structuredClone(s), salaryBatchId=uid();
    if(previous){
        const target=next.transactions.find(t=>t.id===previous.id);
        Object.assign(target,{amount:gross,incomeId,salaryBatchId,
            salaryReconciliation:{amount:previous.amount,incomeId:previous.incomeId??null,confirmedOn:new Date().toISOString()}});
    }else{
        const {existingMovementId,...fields}=income;
        addMovement(next,{...fields,incomeId,salaryBatchId,type:'income',amount:gross});
    }
    for(const debit of debits)addMovement(next,{...debit,salaryBatchId,type:'expense',date,accountId});
    return next;
}
export function simulate(s,t,d){let c=structuredClone(s);addMovement(c,t);return overview(c,d)}
export function prepaymentPosition(s,d=today()){
    const v=overview(s,d), horizon=90;
    const outflows=forecast(s,d,horizon,{includeExpected:false});
    const withIncome=forecast(s,d,horizon);
    const through=addDays(d,horizon);
    const incomesFuture=incomes(s,d,through).reduce((n,x)=>n+x.remaining,0);
    const noIncomeMinimum=outflows.reduce((n,p)=>Math.min(n,p.cash),v.raw);
    const cards=C.cardMetrics(s);
    return {existing:v.balance,committed:v.balance-v.raw,available:v.safe,credit:cards.available,
        futureIncome:incomesFuture,minimumWithIncome:withIncome.reduce((n,p)=>Math.min(n,p.cash),v.raw),
        usable:Math.max(0,noIncomeMinimum),through};
}
export function recommend(s, d) {
    const v = overview(s, d);
    const ordered = [...v.essentials].sort((a,b) => a.dueDate.localeCompare(b.dueDate) || a.id.localeCompare(b.id));
    const other = v.obs.filter(o => !ordered.some(x => x.id === o.id)
        && (o.kind === 'extraordinary' || o.dueDate <= addDays(v.date, 45)));
    let available = Math.max(0, v.balance - v.budgetReserve - v.virtual - v.cardReserve - (s.settings.safetyBuffer || 0));
    let discretionary = prepaymentPosition(s,v.date).usable;
    let balanceAfter = v.balance;
    return [...ordered, ...other].map(o => {
        const essential = ordered.includes(o);
        const cycle = o.kind === 'card_cycle';
        const verified = !o.minimumUnverified && (!cycle || C.verifiedCyclePayment(s, o));
        const backedCycle = cycle && v.cardUnbacked === 0 && v.raw >= 0;
        const deferred = o.suggestedDate > v.date && (!o.dueDate || o.suggestedDate <= o.dueDate);
        const earmark = essential ? Math.min(o.remaining, available) : 0;
        available -= earmark;
        const cap = !verified || o.automatic || deferred ? 0 : essential ? earmark
            : backedCycle || o.remaining <= discretionary ? o.remaining : 0;
        if (!essential && !backedCycle) discretionary -= cap;
        balanceAfter -= cap;
        let action, reason;
        if (o.automatic) {
            action = essential ? 'Reservar y verificar débito' : 'Esperar débito confirmado';
            reason = 'Registrar solamente después de confirmar el débito';
        } else if (!verified) {
            action = 'Reservar y conciliar extracto';
            reason = 'Confirmá el importe exigido antes de decidir el pago';
        } else if (deferred) {
            action = 'Reservar para la fecha planificada';
            reason = 'El compromiso sigue protegido hasta el pago';
        } else if (cap > 0) {
            action = essential ? (cap === o.remaining ? 'Pagar / reservar' : 'Evaluar pago parcial') : 'Evaluar pago anticipado';
            reason = essential ? 'Vence antes del próximo cobro previsto' : 'Considera compromisos y objetivos sin cobros adicionales durante 90 días';
        } else {
            action = 'Esperar / negociar';
            reason = 'Proteger compromisos y liquidez';
        }
        return {...o, recommended:cap, action, reason, after:balanceAfter};
    });
}
export function reserve(s,targetId,amount,name){if(!int(amount)||!amount)throw Error('Reserva inválida');if(targetId.startsWith('card-cycle:'))throw Error('Estos consumos ya tienen reserva automática');const old=s.reserves.find(r=>r.targetId===targetId&&!r.released);if(old){old.amount=amount;old.paidAtCreation=appliedToReserve(s,targetId)}else s.reserves.push({id:uid(),targetId,amount,name,paidAtCreation:appliedToReserve(s,targetId)});return s}
export function undo(s,id){
    const t=s.transactions.find(t=>t.id===id&&!t.historical);
    if(!t)throw Error('Movimiento no editable');
    if(t.adjustment||t.reconciliationOnly||t.cardAction==='ledger_adjustment'||t.verificationStatus==='inferred_not_confirmed')
        throw Error('Registrá una nueva conciliación para corregir este ajuste');
    const batch=t.settlementBatchId?'settlementBatchId':t.goalPurchaseId?'goalPurchaseId':t.salaryBatchId?'salaryBatchId':null;
    if(t.voided)return s;
    const group=batch?s.transactions.filter(entry=>!entry.historical&&!entry.voided&&entry[batch]===t[batch]):[t];
    const purchases=group.filter(p=>p.cardAction==='purchase'||p.promoAction==='purchase'||p.debitCardId&&p.type==='expense');
    const linked=C.purchaseDependencies(s,purchases);
    if(linked.length){
        const describe=({movement:m})=>[m.description||'Movimiento',m.date,m.id].filter(Boolean).join(' · ');
        const confirmed=linked.filter(x=>!x.review), review=linked.filter(x=>x.review);
        throw Error([confirmed.length?'Anulá primero los pagos o reintegros vinculados: '+confirmed.map(describe).join(', '):'',
            review.length?'Revisá la asignación de estos movimientos antes de anular la compra: '+review.map(describe).join(', '):''].filter(Boolean).join('. '));
    }
    for(const entry of group)entry.voided=true;
    return s;
}
function duplicatePairKey(a,b){
    return JSON.stringify([a,b].sort());
}
export function possibleDuplicateMovements(book){
    const through=book.transactions.reduce((last,t)=>{
        const month=typeof t.incomeId==='string'?/:(\d{4}-(?:0[1-9]|1[0-2]))(?:[:]|$)/.exec(t.incomeId)?.[1]:null;
        const periodEnd=month?monthDate(month,31):last;
        return [last,t.date,periodEnd].filter(validDate).sort().at(-1);
    },book.metadata.cutoffDate);
    const horizon=book.incomes.scheduled.reduce((last,i)=>i.date>last?i.date:last,through);
    const owners=new Map(incomes(book,book.metadata.cutoffDate,horizon,{includePending:true,includeSettled:true})
        .flatMap(i=>i.receiptIds.map(id=>[id,i])));
    const reviewed=book.settings.reviewedDuplicateMovements;
    const decisions=new Set(Array.isArray(reviewed)?reviewed:[]);
    const sameDayGroups=new Map(), plannedReceiptGroups=new Map(), pairs=[];
    for(const t of book.transactions){
        if(t.historical||t.voided||t.adjustment||t.reconciliationOnly||t.cardAction==='ledger_adjustment')continue;
        const key=JSON.stringify([t.date,t.type,t.amount,t.accountId,t.toAccountId,t.cardId,t.debitCardId,t.cardAction,
            t.affectsBalance===false,t.promoAction,t.purchaseId,t.refundDestination]);
        const owner=owners.get(t.id);
        const regular=t.type==='income'&&t.affectsBalance!==false&&!t.cardAction&&!t.promoAction;
        const plannedKey=regular&&owner?JSON.stringify([owner.id,t.amount]):null;
        const sameDay=sameDayGroups.get(key)||[];
        const linked=plannedKey?plannedReceiptGroups.get(plannedKey)||[]:[];
        for(const other of new Set([...sameDay,...linked])){
            const pair=duplicatePairKey(t.id,other.id);
            if(decisions.has(pair))continue;
            if(['salaryBatchId','settlementBatchId','goalPurchaseId'].some(field=>t[field]&&t[field]===other[field]))continue;
            const otherOwner=owners.get(other.id);
            const samePlan=plannedKey&&owner===otherOwner;
            const sameReference=Boolean(t.reference&&t.reference===other.reference);
            if(samePlan){
                // Two equal credits alone can be installments. Each must cover the expected amount,
                // or share a receipt reference, before suggesting duplicate reconciliation.
                if(sameReference||owner.amount>0&&t.amount>=owner.amount)pairs.push({id:pair,first:other,second:t,incomeId:owner.id,incomeDate:owner.date});
                continue;
            }
            const income=owner?.id||t.incomeId, otherIncome=otherOwner?.id||other.incomeId;
            if(t.reference&&other.reference&&!sameReference)continue;
            if(income&&otherIncome&&income!==otherIncome||t.obligationId&&other.obligationId&&t.obligationId!==other.obligationId)continue;
            const label=incomeWords(t.description||t.name);
            const unlinkedReceipt=regular&&Boolean(t.incomeId)!==Boolean(other.incomeId)&&Boolean(owner||otherOwner);
            const evidence=sameReference||(income&&income===otherIncome)||unlinkedReceipt
                ||(t.obligationId&&t.obligationId===other.obligationId)||(label&&label===incomeWords(other.description||other.name));
            if(evidence)pairs.push({id:pair,first:other,second:t,incomeId:(owner||otherOwner)?.id,incomeDate:(owner||otherOwner)?.date});
        }
        sameDay.push(t);
        sameDayGroups.set(key,sameDay);
        if(plannedKey){
            linked.push(t);
            plannedReceiptGroups.set(plannedKey,linked);
        }
    }
    return pairs;
}

export function reconcileDuplicateMovement(book,pairId,decision){
    const pair=possibleDuplicateMovements(book).find(p=>p.id===pairId);
    if(!pair)throw Error('La coincidencia ya no requiere revisión');
    const next=structuredClone(book);
    if(decision==='distinct'){
        (next.settings.reviewedDuplicateMovements??=[]).push(pairId);
    }else if([pair.first.id,pair.second.id].includes(decision)){
        const keepId=decision===pair.first.id?pair.second.id:pair.first.id;
        undo(next,decision);
        const keep=next.transactions.find(t=>t.id===keepId), duplicate=next.transactions.find(t=>t.id===decision);
        if(keep.voided)throw Error('Los movimientos pertenecen al mismo lote');
        duplicate.duplicateOf=keep.id;
        if(keep.type==='income'&&!keep.incomeId&&duplicate.incomeId)keep.incomeId=duplicate.incomeId;
    }else throw Error('Elegí una resolución');
    return next;
}
export function importState(current,incoming){validate(incoming);if(JSON.stringify(current)===JSON.stringify(incoming))return current;return structuredClone(incoming)}

export function forecast(s,d=today(),days=30,{includeExpected=true,scenario='base'}={}){
    const end=addDays(d,days), view=overview(s,d), replan=dailyReplanPosition(s,d);
    const income=includeExpected?incomes(s,d,end,{scenario}):[];
    const maximum=scenario==='maximum';
    const outflows=new Map(), inflows=new Map(), activity=new Map();
    const post=(events,date,amount,{kind='bank',name,accountId,bankAmount=kind==='bank'?amount:0}={})=>{
        if(!date||date>end||!(amount>0||bankAmount>0))return;
        const day=date<d?d:date;
        if(amount>0)events.set(day,(events.get(day)||0)+amount);
        const details=activity.get(day)||[];
        details.push({name,accountId,kind,amount,bankAmount,direction:events===inflows?'in':'out'});
        activity.set(day,details);
    };
    const cardLedgers=new Map(s.cards.map(c=>[c.id,C.cardLedger(s,c)]));
    const obligationsDue=obligations(s,addDays(end,31),{maximum}).filter(o=>o.kind!=='card_cycle'&&(committedObligation(o)||o.fundingIncomeId)
        &&o.dueDate&&(o.dueDate<=end||o.suggestedDate&&o.suggestedDate<=end||o.expectedDebitDate&&o.expectedDebitDate<=end));
    const funding=includeExpected?cardFundingPlans(s,d,{scenario}):[];
    const dateFor=o=>o.suggestedDate&&(scenario==='plan'||o.suggestedDate<o.dueDate)?o.suggestedDate:
        loanDebitDate(o)||o.dueDate;
    const openingDate=c=>{
        const item=obligationsDue.find(o=>o.id===c.id);
        return (item&&dateFor(item))||(scenario==='plan'?c.plannedSettlementDate:null)
            ||cardLedgers.get(c.id).buckets.find(b=>b.opening)?.due;
    };
    const covered=new Map(),datedAllocations=[],minima=new Map();
    for(const o of obligationsDue.filter(o=>o.minimumOf&&cardLedgers.has(o.minimumOf))
        .sort((a,b)=>dateFor(a).localeCompare(dateFor(b)))){
        const card=s.cards.find(c=>c.id===o.minimumOf),date=dateFor(o);
        const source=openingDate(card);
        if(date>end||source&&date>=source)continue;
        const previous=minima.get(card.id)||0, amount=Math.min(o.remaining,cardLedgers.get(card.id).oldDebt-previous);
        post(outflows,date,amount,{name:o.name,accountId:o.accountId||card.settlementAccountId});
        covered.set(o.id,amount);
        minima.set(card.id,previous+amount);
    }
    for(const o of obligationsDue){
        if(o.minimumOf&&cardLedgers.has(o.minimumOf))continue;
        const date=dateFor(o);
        if(date>end)continue;
        const future=funding.find(p=>!p.cardId&&p.id===o.id);
        const amount=o.remaining-(minima.get(o.id)||0);
        const shifted=Math.min(amount,future?.allocated||0);
        if(shifted)post(outflows,future.date,shifted,{name:o.name,accountId:o.accountId});
        if(o.goalId)datedAllocations.push({...o,amount:amount-shifted,date});
        else post(outflows,date,amount-shifted,{name:o.name,accountId:o.accountId||s.cards.find(c=>c.id===o.id)?.settlementAccountId});
        covered.set(o.id,o.remaining);
    }
    for(const c of s.cards){
        const ledger=cardLedgers.get(c.id), plans=funding.filter(p=>p.cardId===c.id&&p.allocated);
        const deferred=plans.filter(p=>!p.opening).reduce((n,p)=>n+p.immediate,0);
        post(outflows,d,ledger.newDebt-ledger.installmentDebt-deferred,{kind:'reserve',name:c.name+' · respaldo de consumos'});
        for(const plan of plans.filter(p=>!p.opening))post(outflows,plan.date,plan.immediate,{name:c.name,accountId:c.settlementAccountId});
        if(covered.has(c.id))continue;
        const opening=plans.find(p=>p.opening),date=openingDate(c), afterMinimum=ledger.oldDebt-(minima.get(c.id)||0);
        const shifted=Math.min(afterMinimum,opening?.allocated||0);
        if(shifted)post(outflows,opening.date,shifted,{name:c.name,accountId:c.settlementAccountId});
        post(outflows,date,afterMinimum-shifted,{name:c.name,accountId:c.settlementAccountId});
        covered.set(c.id,(minima.get(c.id)||0)+(date&&date<=end?afterMinimum-shifted:0)+(opening?.date<=end?shifted:0));
    }
    for(const o of C.cardObligations(s)){
        const plan=funding.find(p=>p.id===o.id);
        const card=s.cards.find(c=>c.id===o.cardId);
        post(outflows,o.dueDate,0,{name:o.name,accountId:card?.settlementAccountId,
            bankAmount:Math.max(0,o.remaining-o.financedAmount-(plan?.immediate||0))});
        let pending=plan?.installments||0;
        for(const part of o.allocations){
            const shifted=Math.min(pending,part.amount);
            if(shifted)datedAllocations.push({...part,name:o.name,amount:shifted,date:plan.date});
            if(part.amount>shifted&&o.dueDate<=end)datedAllocations.push({...part,name:o.name,amount:part.amount-shifted,date:o.dueDate});
            pending-=shifted;
        }
    }
    for(const o of goalCommitments(s,end))datedAllocations.push({...o,date:o.dueDate,amount:o.remaining});
    for(const i of income)post(inflows,i.date,i.remaining,{name:i.name,accountId:i.accountId});
    const extra=s.planning?.extraExpense;
    if(maximum&&extra?.enabled&&extra.date>=d)post(outflows,extra.date,extra.amount,{name:extra.name||'Gasto del escenario máximo',accountId:extra.accountId});
    if(replan)post(outflows,d,Math.max(0,maximum?replan.max:replan.ideal),{kind:'budget',name:'Replanificación cotidiana'});
    for(let month=d.slice(0,7);month<=end.slice(0,7);month=nextMonth(month)){
        const date=month===d.slice(0,7)?d:monthDate(month,1);
        const monthBudgets=budgetView(s,date);
        const planDate=s.planning?.dailyBudgets?.[month]?.asOf;
        const effective=planDate&&planDate>date?planDate:date;
        const joint=jointBudgetBalance(s,monthBudgets,effective);
        const budgetDate=replan&&replan.plan.through>=date?addDays(replan.plan.through,1):date;
        const monthEnd=monthDate(month,31);
        const prorate=amount=>budgetDate===date?amount:budgetDate>monthEnd?0:
            Math.floor(amount*(Date.parse(monthEnd)-Date.parse(budgetDate)+86400000)/(Date.parse(monthEnd)-Date.parse(date)+86400000));
        if(joint)post(outflows,budgetDate>effective?budgetDate:effective,
            prorate(Math.max(0,joint.review?joint.plan[maximum?'max':'ideal']:joint[maximum?'max':'ideal'])),
            {kind:'budget',name:'Límite cotidiano conjunto'});
        for(const b of monthBudgets){
            if(joint&&isDaily(b)&&(!Array.isArray(joint?.plan.budgetIds)||joint.plan.budgetIds.includes(b.id)))continue;
            const spentAmount=spent(s,b);
            const linked=obligationsDue.filter(o=>o.budgetId===b.id&&o.dueDate.slice(0,7)===month)
                .reduce((n,o)=>n+(covered.get(o.id)||0),0);
            const immediate=maximum?b.maxAmount:b.amount;
            const full=maximum?b.maxAmount:b.oneOff||b.remainingPlanAsOf?b.amount:b.monthlyAmount??b.amount;
            const coveredByReplan=replan&&isDaily(b)&&!joint;
            const remaining=coveredByReplan?prorate(Math.max(0,full-spentAmount-linked)):Math.max(0,full-spentAmount-linked);
            const now=coveredByReplan?prorate(Math.max(0,immediate-spentAmount-linked)):Math.max(0,immediate-spentAmount-linked);
            const budgetStart=coveredByReplan?budgetDate:date;
            const meta={kind:b.reserveAtEnd?'reserve':'budget',name:b.name,accountId:b.accountId};
            if(b.reserveAtEnd)post(outflows,b.protectUntil&&b.protectUntil>budgetStart?b.protectUntil:budgetStart,remaining,meta);
            else{
                post(outflows,budgetStart,now,meta);
                post(outflows,b.protectUntil&&b.protectUntil>=budgetStart?addDays(b.protectUntil,1):budgetStart,Math.max(0,remaining-now),meta);
            }
        }
    }
    const reserves=s.reserves.filter(r=>!r.released&&!r.targetId.startsWith('card-cycle:')&&!archivedBudgetTarget(s,r.targetId,d.slice(0,7)));
    const coverage=[...reserves.map(r=>{
        const budget=view.budgets.find(b=>b.id===r.targetId);
        return {targetId:r.targetId,amount:covered.get(r.targetId)??(budget?budgetLeft(s,budget):0)};
    }),...datedAllocations.sort((a,b)=>a.date.localeCompare(b.date))];
    const allocation=coverWithReserves(s,coverage,reserves);
    let protectedForGoals=0;
    for(const [i,entry] of coverage.entries())if(entry.date){
        const funded=allocation.covered.get(i);
        protectedForGoals+=funded;
        post(outflows,entry.date,entry.amount-funded,{name:entry.name,accountId:entry.accountId,bankAmount:entry.amount});
    }
    post(outflows,d,protectedForGoals,{kind:'reserve',name:'Respaldo de pagos de objetivos'});
    for(const reserve of reserves)post(outflows,d,allocation.held.get(reserve.targetId)||0,
        {kind:'reserve',name:reserve.name||'Reserva virtual',accountId:reserve.accountId});
    post(outflows,d,s.settings.safetyBuffer||0,{kind:'reserve',name:'Colchón de seguridad'});
    let bankBalance=balance(s),cash=bankBalance;
    const accounts=Object.fromEntries(s.accounts.map(a=>[a.id,accountBalance(s,a.id)]));
    return Array.from({length:days+1},(_,index)=>{
        const date=addDays(d,index),plus=inflows.get(date)||0,minus=outflows.get(date)||0;
        const events=activity.get(date)||[];
        const bankOut=events.filter(e=>e.direction==='out').reduce((n,e)=>n+e.bankAmount,0);
        const opening=bankBalance;
        bankBalance+=plus-bankOut;
        for(const e of events){
            const key=Object.hasOwn(accounts,e.accountId)?e.accountId:'';
            accounts[key]=(accounts[key]||0)+(e.direction==='in'?e.bankAmount:-e.bankAmount);
        }
        cash+=plus-minus;
        return {date,plus,minus,cash,opening,bankBalance,bankOut,assigned:bankBalance-cash,accounts:{...accounts},events};
    });
}

export function projectionSummary(series){
    const months=new Map();
    let minimum=series[0],firstDeficit=null;
    for(const day of series){
        const month=day.date.slice(0,7);
        const row=months.get(month)||{month,start:day.date,opening:day.opening,income:0,outgoing:0,events:[],minimum:day};
        row.end=day.date;
        row.closing=day.bankBalance;
        row.free=day.cash;
        row.assigned=day.assigned;
        row.accounts=day.accounts;
        row.income+=day.plus;
        row.outgoing+=day.bankOut;
        row.events.push(...day.events.map(e=>({...e,date:day.date})));
        row.partial=row.start!==month+'-01'||row.end!==monthDate(month,31);
        if(day.cash<row.minimum.cash)row.minimum=day;
        if(day.cash<minimum.cash)minimum=day;
        if(day.cash<0&&!firstDeficit)firstDeficit=day;
        months.set(month,row);
    }
    return {months:[...months.values()],minimum,firstDeficit,maxDeficit:Math.max(0,-(minimum?.cash??0)),
        deficitMonths:[...months.values()].filter(m=>m.minimum.cash<0).map(m=>m.month)};
}

// Derived values on the private backup help review the plan. Balances are always recomputed from the postings.
export function syncDailyPlanConsumption(book,through=today()){
    for(const [month,plan] of Object.entries(book.planning?.dailyBudgets||{})){
        if(!plan||plan.baselineVersion!==2)continue;
        const date=through.slice(0,7)===month?through:monthDate(month,31);
        const result=month<=through.slice(0,7)?jointBudgetBalance(book,budgetView(book,date),date,plan):null;
        plan.consumedAfterPlan=result&&!plan.baselineReview?result.consumed:null;

    }
    return book;
}
