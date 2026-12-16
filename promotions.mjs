import {memberOffer, hasMemberDates, olimpia, validateProviders, validateLedger} from './memberships.mjs';
// Independent catalog. No network, no personal account data in interchange files.
export const SCHEMA='promociones_v1';
export const norm=v=>String(v??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim();
const clone=structuredClone, int=v=>Number.isSafeInteger(v)&&v>=0;
const dateOK=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(Date.parse(v))&&new Date(v+'T12:00:00Z').toISOString().slice(0,10)===v;
export const empty=()=>({schemaVersion:SCHEMA,generatedAt:null,updatedAt:null,sources:[],banks:[],period:{start:null,end:null},promotions:[],history:[],debitCards:[]});
const amounts=['fixedAmount','minimumPurchase','perPurchaseCap','dailyCap','monthlyCap','totalCap','monthlyPurchaseCap','creditBusinessDays','creditBusinessHours'];
const arrays=['eligibleCards','eligibleBrands','eligibleLevels','branches','days','wallets','exclusions','eligibleDates','excludedDates','processors','modalities','merchants','categoryAliases'];
export function validate(input, known=[]){if(!input||input.schemaVersion!==SCHEMA||!Array.isArray(input.promotions)||!Array.isArray(input.banks)||!Array.isArray(input.sources))throw Error('Formato promociones_v1 requerido');if(input.requiredEngineRevision&&Number(input.requiredEngineRevision)>2.3)throw Error('Actualizá el motor antes de importar este catálogo');validateProviders(input,known);let x=clone(input),ids=new Set();for(let p of x.promotions){if(typeof p.id!=='string'||!p.id.trim()||ids.has(p.id)||(!p.bank&&!memberOffer(p))||!p.merchant||!['discount','rebate','combined'].includes(p.type))throw Error('ID, banco, comercio o tipo inválido');ids.add(p.id);if(!memberOffer(p)&&!x.banks.some(b=>norm(b)===norm(p.bank)))throw Error('Banco no declarado: '+p.bank);for(let k of amounts)if(p[k]!=null&&(!int(p[k])||k==='creditBusinessDays'&&p[k]>3650||k==='creditBusinessHours'&&p[k]>87600))throw Error('Importe inválido: '+k);if(p.percent!=null&&(!Number.isFinite(p.percent)||p.percent<0||p.percent>100))throw Error('Porcentaje inválido');for(let k of arrays)if(p[k]!=null&&!Array.isArray(p[k]))throw Error('Lista inválida: '+k);if([...(p.eligibleDates||[]),...(p.excludedDates||[])].some(v=>!dateOK(v)))throw Error('Fecha específica inválida');for(let k of ['directPercent','directMaxPercent','maxAdvertisedPercent'])if(p[k]!=null&&(!Number.isFinite(p[k])||p[k]<0||p[k]>100))throw Error('Porcentaje inválido: '+k);if(p.rateByModality!=null&&(typeof p.rateByModality!=='object'||Object.values(p.rateByModality).some(v=>!Number.isFinite(v)||v<0||v>100)))throw Error('Tasa por modalidad inválida');if(p.modalityBonusPoints!=null&&(typeof p.modalityBonusPoints!=='object'||Object.values(p.modalityBonusPoints).some(v=>!Number.isFinite(v)||v<0||v>100)))throw Error('Bonificación en puntos porcentuales inválida');if(p.branchDirectory!=null&&(typeof p.branchDirectory!=='object'||Array.isArray(p.branchDirectory)||Object.values(p.branchDirectory).some(v=>!Array.isArray(v)||v.some(b=>typeof b!=='string'))))throw Error('Directorio de sucursales inválido');if(p.days?.some(v=>!Number.isInteger(v)||v<0||v>6))throw Error('Días inválidos');for(let k of ['startDate','endDate','expectedCreditDate'])if(p[k]!=null&&!dateOK(p[k]))throw Error('Fecha inválida');if(p.startDate&&p.endDate&&p.startDate>p.endDate)throw Error('Vigencia invertida');if(p.capScope!=null&&!['card','account','customer','bank','other'].includes(p.capScope))throw Error('Ámbito de tope inválido');if(p.paymentMethod!=null&&!['credit','debit','both','cash','transfer'].includes(p.paymentMethod))throw Error('Medio inválido');if(p.creditDays!=null&&(!int(p.creditDays)||p.creditDays>3650))throw Error('Plazo inválido');}return x}
export function preview(current,raw,today){let x=validate(raw,current.providers),existing=new Map(current.promotions.map(p=>[p.id,p])),out={new:[],modified:[],unchanged:[],expired:[],archived:[],duplicates:[],unverified:[]};for(let p of x.promotions){let old=existing.get(p.id);if(old&&(norm(old.bank)!==norm(p.bank)||old.providerId&&old.providerId!==p.providerId))throw Error('ID reutilizado por otro banco: '+p.id);let same=old&&JSON.stringify(old)===JSON.stringify(p);out[old?(same?'unchanged':'modified'):'new'].push(p);if(p.endDate&&p.endDate<today)out.expired.push(p);if(p.status==='archived')out.archived.push(p);if(p.verification!=='verified'||missing(p).length)out.unverified.push(p);if([...current.promotions,...x.promotions].some(q=>q.id!==p.id&&(!memberOffer(p)||q.providerId===p.providerId)&&norm(q.bank)===norm(p.bank)&&norm(q.merchant)===norm(p.merchant)&&q.type===p.type&&q.startDate===p.startDate&&q.endDate===p.endDate&&q.productKind===p.productKind&&JSON.stringify(q.eligibleDates??null)===JSON.stringify(p.eligibleDates??null)))out.duplicates.push(p)}return out}
export function merge(current,raw,today){let x=validate(raw,current.providers),p=preview(current,x,today),m=new Map(current.promotions.map(p=>[p.id,p]));const providers=[...new Map([...(current.providers||[]),...(x.providers||[])].map(v=>[v.id,v])).values()];
const changedProviders=JSON.stringify(providers)!==JSON.stringify(current.providers||[]);
if(!p.new.length&&!p.modified.length&&!changedProviders)return clone(current);for(let item of x.promotions)m.set(item.id,item);return {...clone(current),...(providers.length?{providers}:{}),catalogRevision:x.catalogRevision??current.catalogRevision,requiredEngineRevision:x.requiredEngineRevision??current.requiredEngineRevision,generatedAt:x.generatedAt??current.generatedAt,updatedAt:x.updatedAt??today,banks:[...new Set([...current.banks,...x.banks])],sources:[...new Map([...current.sources,...x.sources].map(v=>[JSON.stringify(v),v])).values()],period:{start:[...m.values()].map(x=>x.startDate).filter(Boolean).sort()[0]??null,end:[...m.values()].map(x=>x.endDate).filter(Boolean).sort().at(-1)??null},promotions:[...m.values()],history:[...(current.history||[]),{date:today,banks:x.banks,added:p.new.length,modified:p.modified.length,expired:p.expired.length}]}}
export function missing(p){let a=[];
if(memberOffer(p)){
    if(!hasMemberDates(p))a.push('Vigencia');
    if(!p.source)a.push('Fuente');
    if(p.percent==null&&p.fixedAmount==null)a.push('Descuento');
    if(!p.noCapsConfirmed&&[p.perPurchaseCap,p.dailyCap,p.monthlyCap,p.totalCap,p.monthlyPurchaseCap].every(v=>v==null))a.push('Topes');
    return a;
}for(let k of ['startDate','endDate','paymentMethod','capScope'])if(p[k]==null)a.push(k);if(p.percent==null&&p.fixedAmount==null&&!Object.keys(p.rateByModality||{}).length)a.push('importe del beneficio');if(p.eligibleCards==null&&p.eligibleBrands==null&&p.eligibleLevels==null)a.push('tarjetas elegibles');if(p.perPurchaseCap==null&&p.dailyCap==null&&p.monthlyCap==null&&p.totalCap==null&&p.monthlyPurchaseCap==null&&!p.noCapsConfirmed)a.push('topes');if(['rebate','combined'].includes(p.type)&&p.creditDays==null&&p.creditBusinessDays==null&&p.creditBusinessHours==null&&p.expectedCreditDate==null)a.push('plazo de acreditación');return a}
export function validDate(p,d){return p.status!=='archived'&&p.status!=='inactive'&&(!p.startDate||p.startDate<=d)&&(!p.endDate||p.endDate>=d)&&(!p.eligibleDates?.length||p.eligibleDates.includes(d))&&(!p.excludedDates?.includes(d))&&(!p.days?.length||p.days.includes(new Date(d+'T12:00:00Z').getUTCDay()))}
export function eligible(p,instrument){if(memberOffer(p)||!instrument||norm(instrument.bank)!==norm(p.bank))return false;let method=instrument.method||'credit';if(p.paymentMethod&&p.paymentMethod!=='both'&&p.paymentMethod!==method)return false;let match=(arr,vals)=>!arr?.length||arr.some(a=>vals.some(v=>norm(a)===norm(v)));return match(p.eligibleCards,[instrument.id,instrument.name,instrument.product,instrument.productCategory])&&match(p.eligibleBrands,[instrument.brand])&&match(p.eligibleLevels,[instrument.level,instrument.category,instrument.product,instrument.productCategory])}
export function scopeKey(p,instrument){let scope=p.capScope||'customer';let identity=scope==='card'?instrument?.id:scope==='account'?(instrument?.method==='debit'?instrument?.accountId:instrument?.cardAccountId):scope==='other'?p.scopeId:norm(p.bank);return identity==null?null:`${p.capGroupId||p.id}|${scope}|${identity}|${p.accumulationPeriodId||'default'}`}
const live=s=>s.transactions.filter(t=>!t.voided&&!t.historical);
const refunds=(s,id)=>live(s).filter(t=>t.purchaseId===id&&(t.cardAction==='refund'||t.promoAction==='refund')).reduce((n,t)=>n+t.amount,0);
export function claims(s){return live(s).filter(t=>t.promotionId&&(t.cardAction==='purchase'||t.promoAction==='purchase')).map(t=>{let credited=refunds(s,t.id),expected=t.expectedRefund||0,status=t.promotionClaimStatus||(!expected?'not_applicable':credited>=expected?'credited':credited?'partial':'pending');if(expected&&credited>=expected)status='credited';else if(credited&&['pending','estimated','partial'].includes(status))status='partial';return {t,credited,expected,status,actualDates:live(s).filter(r=>r.purchaseId===t.id&&(r.cardAction==='refund'||r.promoAction==='refund')).map(r=>r.date),consumed:(t.capBenefitKind==='rebate'?0:t.discountAmount||0)+(['not_applied','expired'].includes(status)?credited:Math.max(credited,expected))}})}
export function usage(s,p,instrument,d){let key=scopeKey(p,instrument);let all=claims(s).filter(x=>(key!=null&&x.t.promotionScopeKey===key)||(!x.t.promotionScopeKey&&x.t.promotionId===p.id&&(!instrument||p.capScope!=='card'||x.t.cardId===instrument.id)));let sum=a=>a.reduce((n,x)=>n+x.consumed,0);return {key,monthlyPurchases:all.filter(x=>x.t.date.slice(0,7)===d.slice(0,7)).reduce((n,x)=>n+(x.t.capPurchaseAmount??x.t.originalAmount??x.t.amount),0),daily:sum(all.filter(x=>x.t.date===d)),monthly:sum(all.filter(x=>x.t.date.slice(0,7)===d.slice(0,7))),total:sum(all),estimated:all.reduce((n,x)=>n+(x.t.discountAmount||0)+x.expected,0),credited:all.reduce((n,x)=>n+(x.t.discountAmount||0)+x.credited,0),pending:all.reduce((n,x)=>n+(['not_applied','expired'].includes(x.status)?0:Math.max(0,x.expected-x.credited)),0)}}
export function merchantMatches(p,merchant,partial=false){if(!merchant)return true;let names=[p.merchant,...(p.merchants||[])].map(norm),q=norm(merchant);return names.some(n=>partial?n.includes(q):n===q)}
export function branchesFor(p, merchant, partial = false) {
    const entries = Object.entries(p.branchDirectory || {});
    const matching = entries.filter(([name]) => !merchant
        || (partial ? norm(name).includes(norm(merchant)) : norm(name) === norm(merchant)));
    return matching.length ? matching.flatMap(([, branches]) => branches) : p.branches || [];
}
export function branchMatches(p, branch, merchant) {
    return branchesFor(p, merchant, true).some(name => norm(name).includes(norm(branch)));
}
export function quote(s,p,instrument,{amount,date,merchant,category,branch,time,wallet,modality,processor,conditionsConfirmed=false,actualCharge,eligiblePurchaseAmount,rebateBaseConfirmed,productKind}){
 let warnings=missing(p),valid=validDate(p,date)&&eligible(p,instrument)&&merchantMatches(p,merchant)&&(!p.category||!category||norm(p.category)===norm(category)||(p.categoryAliases||[]).some(x=>norm(x)===norm(category)))&&amount>=(p.minimumPurchase||0);
 if(!merchant)warnings.push('Confirmar comercio');
 if(p.merchants?.length&&(!merchant||norm(merchant)===norm(p.merchant)))warnings.push('Confirmar comercio adherido');
 let entries=branchesFor(p,merchant);
 if(entries?.length&&!entries.some(v=>norm(v)===norm(branch)))warnings.push('Sucursal por confirmar');
 if(p.requiresBranchConfirmation&&!entries?.length&&!conditionsConfirmed)warnings.push('Confirmar sucursal adherida');
 if(p.wallets?.length&&!p.wallets.some(v=>norm(v)===norm(wallet)))warnings.push('Billetera requerida');
 if(p.modalities?.length&&!p.modalities.includes(modality))warnings.push('Modalidad de pago no confirmada o no elegible');
 if(p.processors?.length&&!p.processors.includes(processor))warnings.push('Procesadora no confirmada o no elegible');
 if(p.productKind&&p.productKind!==productKind)warnings.push('Producto o servicio elegible por confirmar');
 if(p.hours&&(typeof p.hours!=='object'||!time||!p.hours.start||!p.hours.end||(p.hours.start<=p.hours.end?(time<p.hours.start||time>p.hours.end):(time<p.hours.start&&time>p.hours.end))))warnings.push('Horario por confirmar');
 if(p.verification!=='verified')warnings.push('Fuente/condiciones por verificar');
 if((p.conditions||p.financingConditions||p.exclusions?.length||p.stackingConditions)&&!conditionsConfirmed)warnings.push('Revisar condiciones documentales');
 let u=usage(s,p,instrument,date);if(!u.key)warnings.push('Ámbito del tope por confirmar');
 if(p.capScope==='account'&&instrument?.method!=='debit'&&!instrument?.cardAccountId)warnings.push('Cuenta de tarjeta por confirmar (incluye adicionales)');
 let remaining=Math.max(0,Math.min(p.perPurchaseCap??Infinity,p.dailyCap==null?Infinity:p.dailyCap-u.daily,p.monthlyCap==null?Infinity:p.monthlyCap-u.monthly,p.totalCap==null?Infinity:p.totalCap-u.total));
 let purchaseRemaining=p.monthlyPurchaseCap==null?Infinity:Math.max(0,p.monthlyPurchaseCap-u.monthlyPurchases);
 let rate=p.rateByModality?p.rateByModality[modality]:p.percent;if(p.rateByModality&&rate==null)warnings.push('Porcentaje depende de modalidad');
 let direct=0,rebate=0,charge=amount,capPurchaseAmount=amount;
 if(p.type==='discount'){direct=valid?Math.max(0,Math.min(amount,(purchaseRemaining<=0?0:p.fixedAmount??Math.floor(Math.min(amount,purchaseRemaining)*(rate||0)/100)),remaining)):0;charge=amount-direct;}
 if(p.type==='combined'){
   if(p.directMaxPercent!=null){if(Number.isSafeInteger(actualCharge)&&actualCharge>=0&&actualCharge<=amount&&amount-actualCharge<=Math.floor(amount*p.directMaxPercent/100)){direct=valid?amount-actualCharge:0;}else warnings.push('Descuento de hasta '+p.directMaxPercent+'%: confirmar cargo real');}
   else direct=valid?Math.floor(amount*(p.directPercent||0)/100):0;
   charge=amount-direct;
 }
 if(p.type==='rebate'||p.type==='combined'){
   let base=p.type==='rebate'?amount:p.rebateBase==='charged'?charge:p.rebateBase==='original'?amount:Number.isSafeInteger(rebateBaseConfirmed)&&rebateBaseConfirmed>=0&&rebateBaseConfirmed<=amount?rebateBaseConfirmed:null;
   if(p.type==='combined'&&base==null)warnings.push('Base de reintegro no informada; confirmar antes de calcular');
   if(p.purchaseCapBase==='charged')capPurchaseAmount=charge;else if(p.purchaseCapBase==='original'||p.type!=='combined')capPurchaseAmount=amount;else if(Number.isSafeInteger(eligiblePurchaseAmount)&&eligiblePurchaseAmount>=0&&eligiblePurchaseAmount<=amount)capPurchaseAmount=eligiblePurchaseAmount;else{capPurchaseAmount=amount;warnings.push('Base del tope de compras no informada; se usa importe original como estimación prudente');}
   if(base!=null&&valid){let eligibleBase=Math.min(base,purchaseRemaining,capPurchaseAmount);rebate=eligibleBase<=0?0:Math.max(0,Math.min(charge,p.fixedAmount??Math.floor(eligibleBase*(rate||0)/100),remaining));}
 }
 if(p.monthlyPurchaseCap!=null&&purchaseRemaining===0)warnings.push('Tope de compras agotado');
 return {valid,benefit:direct+rebate,direct,rebate,charge,final:charge-rebate,remaining:Number.isFinite(remaining)?remaining:null,purchaseRemaining:Number.isFinite(purchaseRemaining)?purchaseRemaining:null,capPurchaseAmount,warnings,scopeKey:u.key};
}
function weekdayDeadline(date,n){let dt=new Date(date+'T12:00:00Z');while(n>0){dt.setUTCDate(dt.getUTCDate()+1);if(dt.getUTCDay()!==0&&dt.getUTCDay()!==6)n--;}return dt.toISOString().slice(0,10)}
export function purchaseFields(p,q,amount,date){let expected=q.rebate??(p.type==='rebate'?q.benefit:0);let business=p.creditBusinessDays??(p.creditBusinessHours==null?null:Math.ceil(p.creditBusinessHours/24));let due=p.expectedCreditDate??(business!=null?weekdayDeadline(date,business):p.creditDays==null?null:new Date(Date.parse(date+'T12:00:00Z')+p.creditDays*86400000).toISOString().slice(0,10));return {promoAction:'purchase',promotionId:p.id,promotionScopeKey:q.scopeKey,promotionBank:p.bank,promotionCategory:p.category,originalAmount:amount,discountAmount:q.direct??(p.type==='discount'?q.benefit:0),expectedRefund:expected,expectedCreditDate:due,expectedCreditDateEstimated:business!=null,capPurchaseAmount:q.capPurchaseAmount??amount,capBenefitKind:p.type==='combined'?'rebate':null,promotionClaimStatus:expected?'pending':'not_applicable'}}
export function metrics(s,period){let all=claims(s),inPeriod=t=>!period||t.date?.startsWith(period);let result={discounts:0,credited:0,pending:0,fees:0,net:0,byBank:{},byCard:{},byCategory:{}};function add(t,k,n,origin=t){result[k]+=n;for(let [dim,key] of [['byBank',origin.promotionBank||s.cards.find(c=>c.id===origin.cardId)?.bank||'Sin banco'],['byCard',origin.cardId||origin.debitCardId||'Otros'],['byCategory',origin.category||'Otros']]){const group=result[dim];if(!Object.hasOwn(group,key))Object.defineProperty(group,key,{value:{discounts:0,credited:0,pending:0,fees:0,net:0},enumerable:true});let r=group[key];r[k]+=n;r.net=r.discounts+r.credited-r.fees}}for(let x of all){if(inPeriod(x.t)){add(x.t,'discounts',x.t.discountAmount||0);if(!['not_applied','expired'].includes(x.status))add(x.t,'pending',Math.max(0,x.expected-x.credited))}}for(let t of live(s).filter(inPeriod)){if(t.cardAction==='refund'||t.promoAction==='refund'){let origin=s.transactions.find(x=>x.id===t.purchaseId);if(origin?.promotionId)add(t,'credited',t.amount,origin)}if(t.cardFee)add(t,'fees',t.amount)}result.net=result.discounts+result.credited-result.fees;return result}
export function exportCatalog(c){const {history,debitCards,memberships,memberEntries,categoryOverrides,...rest}=c;
    if(rest.promotions.some(p=>p.providerId===olimpia.id)&&!rest.providers?.some(p=>p.id===olimpia.id))
        rest.providers=[...(rest.providers||[]),olimpia];
    return clone(rest)}

export const PRIVATE_CATALOG_SCHEMA = 'promociones_respaldo_privado_v1';

export function restorePrivateCatalog(raw, accounts) {
    if (raw?.schemaVersion !== PRIVATE_CATALOG_SCHEMA) throw Error('Respaldo privado de promociones inválido');
    const catalog = validate(raw.catalog);
    if (!Array.isArray(catalog.history) || !Array.isArray(catalog.debitCards)) {
        throw Error('Faltan historial o tarjetas de débito');
    }
    const ids = new Set();
    for (const card of catalog.debitCards) {
        if (!card || !['id','name','bank','accountId'].every(key => typeof card[key] === 'string' && card[key].trim())
            || ids.has(card.id) || !accounts.some(account => account.id === card.accountId)) {
            throw Error('Tarjeta de débito inválida o sin cuenta asociada. Restaurá primero el respaldo financiero correspondiente.');
        }
        ids.add(card.id);
    }
    if (catalog.history.some(entry => !entry || !dateOK(entry.date) || !Array.isArray(entry.banks)
        || !int(entry.added) || !int(entry.modified))) throw Error('Historial de promociones inválido');
    validateLedger(catalog);
    return catalog;
}
