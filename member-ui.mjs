import * as B from './memberships.mjs';
import * as P from './promotions.mjs';
import {uid,addDays} from './engine.mjs';

export function membershipQuote(catalog,p,context){
    const {date,amount,branch,time,merchant,conditionsConfirmed}=context;
    if(!B.eligibleMember(catalog,p,date).length)return {warning:'Se requiere una membresía activa de categoría compatible'};
    if(!P.validDate(p,date)||merchant&&!P.merchantMatches(p,merchant)||amount<(p.minimumPurchase||0))
        return {warning:'Fecha, comercio o importe fuera de las condiciones'};
    if(!Number.isSafeInteger(amount)||amount<=0||!B.hasMemberDates(p)||p.verification!=='verified'
        ||!p.source||p.percent==null&&p.fixedAmount==null)return {warning:'Vigencia, fuente o descuento por verificar'};
    if((p.conditions||p.exclusions?.length||p.requiresBranchConfirmation||p.financingConditions)&&!conditionsConfirmed
        ||p.merchants?.length&&(!merchant||!p.merchants.some(m=>P.norm(m)===P.norm(merchant)))
        ||(p.branches?.length||p.branchDirectory)&&(!branch||!P.branchesFor(p,merchant).some(b=>P.norm(b)===P.norm(branch)))
        ||p.hours&&(!time||!p.hours.start||!p.hours.end||(p.hours.start<=p.hours.end?(time<p.hours.start||time>p.hours.end):(time<p.hours.start&&time>p.hours.end)))
        ||p.productKind&&p.productKind!==context.productKind)
        return {warning:'Confirmá los requisitos del comercio'};
    if(p.dailyCap!=null||p.monthlyCap!=null||p.totalCap!=null||p.monthlyPurchaseCap!=null||p.capGroupId
        ||p.perPurchaseCap==null&&!p.noCapsConfirmed || p.paymentMethod||p.modalities?.length||p.processors?.length
        ||p.eligibleBrands?.length||p.eligibleCards?.length||p.eligibleLevels?.length||p.wallets?.length||p.rateByModality)
        return {warning:'Tope disponible o condiciones del medio de pago por verificar'};
    const direct=Math.min(amount,p.fixedAmount??Math.floor(amount*p.percent/100),p.perPurchaseCap??Infinity);
    return {direct,net:amount-direct};
}
export function createMemberUI({get,set,day,btn,card,fld,select,open,row,M}){
    const all=()=>get().memberships||[];
    const offers=()=>get().promotions.filter(B.memberOffer);
    const name=p=>B.providerName(get(),p);
    const providerOpts=()=>B.providers(get()).filter(p=>p.type==='membership').map(p=>[p.id,p.name]);
    function panel(){
        return card('Membresías',btn('Registrar membresía','promo-member-edit')+btn('Agregar beneficio de socio','promo-member-offer')
            +'<p><a href="https://www.clubolimpia.com.py/red-de-beneficios" target="_blank" rel="noopener noreferrer">Red de Beneficios del Club Olimpia</a></p>'
            +all().map(m=>row(name(m),m.active&&m.start<=day()&&(!m.expiry||m.expiry>=day())?'Activa':'Inactiva o fuera de vigencia',
                [m.category,m.expiry&&'Vence '+m.expiry,m.fee==null?'Cuota por confirmar':M(m.fee)].filter(Boolean).join(' · '))
                +btn('Editar membresía','promo-member-edit',m.id)+btn('Registrar cuota pagada','promo-member-fee',m.id)).join('')
            +'<details><summary>Historial de membresías</summary>'+[...(get().memberEntries||[])].reverse().map(e=>
                row(e.kind==='fee'?'Cuota pagada':get().promotions.find(p=>p.id===e.promotionId)?.merchant,M(e.amount),e.date)).join('')+'</details>');
    }
    function edit(id){
        const m=all().find(m=>m.id===id);
        open('Registrar o editar membresía',(m?row('Proveedor',name(m)):select('provider','Proveedor',providerOpts()))
            +fld('category','Categoría de socio','text',m?.category||'')
            +select('active','Estado',[['yes','Activa'],['no','Inactiva']],m?.active===false?'no':'yes')
            +fld('start','Inicio','date',m?.start||day(),'required')+fld('expiry','Vencimiento, si se conoce','date',m?.expiry||'')
            +select('frequency','Frecuencia de cuota',[['monthly','Mensual'],['annual','Anual']],m?.frequency)
            +fld('fee','Cuota en guaraníes, si se conoce','number',m?.fee??'','min="0" step="1"'),async f=>{
                const updated={id:m?.id||uid(),providerId:m?.providerId||f.provider,category:f.category.trim()||null,
                    active:f.active==='yes',start:f.start,expiry:f.expiry||null,frequency:f.frequency,fee:f.fee===''?null:Number(f.fee)};
                const next={...get(),memberships:[...all().filter(x=>x.id!==updated.id),updated]};
                B.validateLedger(next);await set(next);return true;
            });
    }
    function offer(id){
        const old=offers().find(p=>p.id===id);
        open('Beneficio de socio',(old?row('Proveedor',name(old)):select('provider','Proveedor',providerOpts()))
            +fld('merchant','Comercio','text',old?.merchant||'','required')+fld('category','Rubro','text',old?.category||'')
            +fld('percent','Descuento informado (%)','number',old?.percent??'','min="0" max="100" step="any"')
            +fld('start','Vigente desde','date',old?.startDate||'')+fld('end','Vigente hasta','date',old?.endDate||'')
            +fld('source','Fuente documental','text',typeof old?.source==='string'?old.source:'')
            +select('verified','Verificación',[['pending','Pendiente'],['verified','Verificada documentalmente']],old?.verification)
            +fld('memberCategories','Categorías de socio documentadas (separadas por coma)','text',(old?.memberCategories||[]).join(', '))
            +fld('cap','Tope por compra documentado','number',old?.perPurchaseCap??'','min="0" step="1"')
            +select('caps','Ausencia de topes',[['unknown','Sin confirmar'],['none','La fuente confirma que no hay topes']],old?.noCapsConfirmed?'none':'unknown')
            +select('stacking','Acumulación',Object.entries(B.stackingLabels),old?.stacking||'unknown')
            +fld('conditions','Condiciones documentadas','text',old?.conditions||''),async f=>{
                const p={...old,id:old?.id||uid(),providerId:old?.providerId||f.provider,merchant:f.merchant.trim(),category:f.category||null,
                    type:'discount',startDate:f.start||null,endDate:f.end||null,percent:f.percent===''?null:Number(f.percent),
                    source:f.source.trim()||old?.source||null,conditions:f.conditions||null,stacking:f.stacking,verification:f.verified,memberCategories:f.memberCategories.trim()?f.memberCategories.split(',').map(v=>v.trim()).filter(Boolean):null,
                    perPurchaseCap:f.cap===''?null:Number(f.cap),noCapsConfirmed:f.caps==='none'?true:null};
                if(!p.source&&(p.verification==='verified'||p.stacking==='yes'||p.noCapsConfirmed))throw Error('Indicá la fuente de las condiciones confirmadas');
                if(p.perPurchaseCap!=null&&p.noCapsConfirmed)throw Error('Revisá el tope documentado');
                await set(P.merge(get(),{schemaVersion:P.SCHEMA,banks:[],sources:[],promotions:[p]},day()));return true;
            });
    }
    function record(id,kind){
        const fee=kind==='fee',p=fee?null:offers().find(p=>p.id===id);
        const members=fee?all().filter(m=>m.id===id):all().filter(m=>m.providerId===p.providerId);
        if(!members.length)throw Error('Registrá una membresía del proveedor');
        const choices=members.map(m=>[m.id,[name(m),m.category,m.start].filter(Boolean).join(' · ')]);
        const entryId=uid();
        open(fee?'Registrar cuota pagada':'Registrar descuento obtenido',select('member','Membresía',choices)
            +fld('date','Fecha del comprobante','date',day(),'required')
            +fld('amount',fee?'Cuota efectivamente pagada':'Descuento efectivamente obtenido','number',fee?members[0].fee??'':'','required min="1" step="1"')
            +(fee?fld('period','Periodo abonado','month',day().slice(0,7),'required'):fld('ref','Referencia local del comprobante','text','','required'))
            +'<p>Este registro se usa para el informe de ahorro de membresías.</p>',async f=>{
                const m=members.find(m=>m.id===f.member);
                if(!m||!B.isoDate(f.date)||f.date>day())throw Error('Verificá la fecha y la membresía');
                if(!fee && (!B.eligibleMember(get(),p,f.date).some(x=>x.id===m.id)||!P.validDate(p,f.date)))
                    throw Error('El beneficio o la membresía no están vigentes');
                const e={id:entryId,membershipId:m.id,date:f.date,amount:Number(f.amount),kind,
                    ...(fee?{period:m.frequency==='monthly'?f.period:f.period.slice(0,4)}:{promotionId:p.id,reference:f.ref.trim()})};
                await set(B.appendEntry(get(),e));return true;
            });
    }
    function calendar(first,last){
        const entries=[], campaigns=offers();
        for(let date=first;date<=last;date=addDays(date,1)){
            for(const p of campaigns)if(B.hasMemberDates(p)
                && P.validDate(p,date)&&B.eligibleMember(get(),p,date).length){
                entries.push({date,type:'Beneficio de socio',label:p.merchant,benefitId:p.id,
                    detail:name(p)+(p.verification==='verified'?'':' · Por verificar')});
            }
        }
        return entries;
    }
    return {panel,calendar,edit,offer,record};
}
