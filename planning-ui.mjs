import * as E from './engine.mjs';
import * as F from './finance.mjs';
import * as P from './planning.mjs';
import {quoteGoalPurchase,simulateGoalPurchase,buildGoalPurchase} from './goal-finance.mjs';

export function planningUI({state,day,open,btn,fld,select,row,card,M,esc,commit,render}){
    const amount=(k,label,v='',required=false)=>fld(k,label,'number',v??'','min="0" step="1" '+(required?'required':''));
    const date=(k,label,v)=>fld(k,label,'date',v||'');
    const opt=(v)=>v===''?null:Number(v);
    const accounts=()=>state().accounts.filter(a=>!a.archived).map(a=>[a.id,a.alias||a.name]);
    const update=async fn=>{const next=structuredClone(state());next.planning??={version:1};fn(next);await commit(next);return true;};
    let scenarios={scenario:'base',months:12,method:'avalanche',extra:0};
    function view(){
        const s=state(),d=day(),v=E.overview(s,d);
        const forecast=E.forecast(s,d,90,scenarios);
        const low=forecast.reduce((a,b)=>a.cash<=b.cash?a:b);
        const position=E.prepaymentPosition(s,d), extra=Math.min(scenarios.extra,position.usable);
        const plan=P.debtPlan(s,d,scenarios.method,extra);
        const funding=extra<scenarios.extra?'El aporte simulado se reduce al excedente utilizable.':'';
        const risk=funding?'<p class="bad">'+funding+'</p>':'';
        const visits=Array.isArray(s.planning?.psychology)?s.planning.psychology:s.planning?.psychology?.visits||[];
        return card('Planificación',row('Saldo bancario',M(v.balance))+row('Dinero libre después de compromisos',M(v.raw))
            +row('Asignado hasta el próximo cobro',M(v.commitments+v.budgetReserve+v.virtual+v.cardReserve),v.horizon)
            +row('Menor saldo proyectado a 90 días',M(low.cash),low.date)+btn('Cambiar escenario','plan-scenario')
            +btn('Proyección mensual','plan-months')+btn('Flujos por cuenta','plan-accounts')+btn('Ahorro mensual','plan-saving')+btn('Programar consulta','plan-health')
            +btn('Configurar guardias y feriados','plan-guards')+btn('Aumentos previstos','plan-raise')+btn('Gasto extraordinario o vehículo','plan-extra')+btn('Nueva fuente recurrente','plan-source'))
            +card('Consultas puntuales',visits.map(x=>row(x.visitType==='couple'?'Consulta de pareja':'Consulta individual',
                M(x.amount??0),x.date||'Sin fecha')+btn('Editar consulta','plan-health',x.id)).join('')||'<p>Sin consultas programadas.</p>')
            +card('Plan libre de deudas',row('Dinero existente',M(position.existing))+row('Dinero comprometido',M(position.committed))
                +row('Dinero disponible hoy',M(position.available))+row('Crédito disponible',M(position.credit),'Línea bancaria')
                +row('Ingresos futuros a 90 días',M(position.futureIncome))+row('Excedente utilizable',M(position.usable),'Protege los compromisos hasta '+position.through)
                +row('Aporte extraordinario utilizado en el escenario',M(extra))+risk+(plan.warning?row('Datos pendientes',plan.warning):
                row('Cancelación estimada',plan.end)+row('Meses ahorrados',plan.saved??'Por determinar')
                +'<p>Simulación con cuota liberada reinvertida. Confirmá liquidación y comisiones de prepago.</p>'
                +'<div aria-label="Saldo simulado">'+plan.points.filter((_,i)=>i%12===0||i===plan.points.length-1).map(n=>
                    '<meter min="0" max="'+(plan.points[0]||1)+'" value="'+n+'"></meter> '+M(n)).join('<br>')+'</div>'));
    }
    function goalPurchase(id){
        const [goalId,milestoneId]=JSON.parse(id),g=state().goals.find(g=>g.id===goalId);
        if(!g)throw Error('Objetivo no encontrado');
        const m=g.paymentPlan?.find(m=>m.id===milestoneId), d=day();
        const prior=state().transactions.findLast(t=>t.goalPurchaseId&&!t.voided&&t.goalId===goalId
            &&(t.milestoneId||null)===milestoneId&&t.financing)?.financing;
        let shown=null,record=false;
        const estimate=node=>{
            const summary=document.getElementById('goal-finance-preview');
            summary.innerHTML=node;
        };
        open('Simular compra para '+(m?.name||g.name),
            select('mode','Modalidad',[['cash','Efectivo'],['transfer','Transferencia'],['single','Tarjeta en un pago'],
                ['installments','Tarjeta en cuotas'],['mixed','Entrega y saldo en cuotas']],prior?.mode||'cash')
            +select('account','Cuenta de pago',accounts(),prior?.accountId)
            +select('card','Tarjeta',[['','Seleccioná una tarjeta'],...state().cards.map(c=>[c.id,c.name])])
            +amount('price','Precio al contado',prior?.cashPrice??m?.amount??g.agreedTotal??g.amount,true)
            +amount('total','Precio total financiado, incluida la entrega',prior?.total)
            +amount('down','Entrega inicial',prior?.down)
            +select('downMethod','Medio de la entrega (modalidad mixta)',[['transfer','Transferencia'],['cash','Efectivo']],prior?.downMethod)
            +amount('principal','Capital financiado',prior?.principal)
            +fld('count','Cantidad de cuotas','number',prior?.schedule.length??6,'min="1" max="120" step="1"')
            +select('interest','Interés',[['unknown','Según precio total informado'],['none','Sin intereses'],['rate','Tasa documentada']],prior?.interestFree?'none':prior?.rate!=null?'rate':'unknown')
            +fld('rate','Tasa anual (%)','number',prior?.rate??'','min="0" step="any"')
            +amount('fees','Comisiones incluidas en el total',prior?.fees)
            +amount('financeCost','Costo financiero total informado (opcional)',prior?.financeCost)
            +date('date','Fecha de compra',d)+date('firstDue','Primer vencimiento',null)
            +amount('monthly','Cuota mensual pactada (opcional)')
            +select('limitBasis','Consumo inicial de la línea de crédito',[['total','Saldo total financiado'],['principal','Solo capital, según el banco']],prior?.limitBasis)
            +'<div id="goal-finance-preview" aria-live="polite"></div>'
            +'<button id="goal-use-mixed" type="button" hidden>Cambiar a modalidad mixta</button>'
            +'<button id="goal-record" type="button" hidden>Registrar compra realizada</button>',async f=>{
                const number=key=>f[key]===''?null:Number(f[key]);
                const base={goalId,milestoneId,accountId:f.account,cardId:f.card,date:f.date,mode:f.mode,cashPrice:+f.price,
                    total:number('total'),down:number('down'),downMethod:f.downMethod,principal:number('principal'),rate:f.interest==='rate'?number('rate'):null,
                    interestFree:f.interest==='none',fees:number('fees'),count:+f.count,firstDue:f.firstDue,monthly:number('monthly'),limitBasis:f.limitBasis};
                const register=record;
                record=false;
                if(['single','installments'].includes(f.mode)&&base.down>0)
                    document.getElementById('goal-use-mixed').hidden=false;
                if(!['cash','transfer'].includes(f.mode)&&f.interest==='rate'&&base.rate==null)throw Error('Indicá la tasa documentada');
                const quote=quoteGoalPurchase(state(),base);
                if(f.financeCost!==''&&quote.card&&+f.financeCost!==quote.financeCost)throw Error('El costo financiero debe coincidir con la diferencia entre el total y el contado');
                const signature=JSON.stringify(base);
                if(register&&shown===signature){
                    if(!confirm('¿Confirmás que la compra y la entrega indicada ya se realizaron?'))return false;
                    if(quote.warnings.length&&!confirm(quote.warnings.join('\n')+'\n¿Registrar la compra efectuada?'))return false;
                    await commit(buildGoalPurchase(state(),quote));return true;
                }
                const plan=simulateGoalPurchase(state(),quote,d);
                const deficit=plan.monthly.filter(p=>p.minimum<0).map(p=>p.month);
                const mayRecord=quote.date<=d&&quote.down<=E.accountBalance(state(),quote.accountId)&&(!quote.card||quote.limitCharge<=quote.creditBefore);
                const options=[{label:'Contado',mode:'cash'},...(base.cardId?[{label:'Pago único',mode:'single',count:1},
                    ...[...new Set([3,6,9,12,base.count])].filter(n=>n>1&&n<=120).map(count=>({label:count+' cuotas',mode:base.mode==='mixed'?'mixed':'installments',count}))]:[])];
                const comparisons=options.map(item=>{
                    try {
                        const sameTerms=item.mode===base.mode&&item.count===base.count;
                        const sharedTotal=sameTerms?base.total:null;
                        const variant=quoteGoalPurchase(state(),{...base,mode:item.mode,count:item.count,total:sharedTotal,
                            monthly:null,principal:null,down:item.mode==='mixed'?base.down:null,fees:sharedTotal==null?null:base.fees,rate:null,interestFree:false});
                        const result=simulateGoalPurchase(state(),variant,d);
                        return row(item.label,M(result.total),'Entrega '+M(result.down)+' · primera cuota '+M(result.schedule[0]?.amount||0)
                            +' · menor saldo '+M(result.minimum.cash)+' · mínimo en 90 días '+M(result.first90.cash)
                            +(result.afterFirst?' · mínimo desde primera cuota '+M(result.afterFirst.cash):'')
                            +(result.card?' · consumo de línea '+M(result.limitCharge)+' · crédito restante '+M(result.creditAfter):'')
                            +' · costo financiero '+M(result.financeCost)+' · variación del disponible '+M(result.changeFree)
                            +(result.warnings.length?' · revisar condiciones':''));
                    }catch(error){return row(item.label,error.message);}
                }).join('');
                estimate(card('Resultado de la simulación',row('Crédito antes',plan.creditBefore==null?'No aplica':M(plan.creditBefore))
                    +row('Crédito después',plan.creditAfter==null?'No aplica':M(plan.creditAfter))+row('Entrega necesaria',M(plan.down))
                    +row('Cuota adicional',M(plan.schedule[0]?.amount||0),plan.schedule.length>1?'Última cuota '+M(plan.schedule.at(-1).amount):'')
                    +row('Costo financiero total',M(plan.financeCost))+row('Saldo bancario después de la entrega',M(plan.liquidity))
                    +row('Disponible tras asignaciones',M(plan.free),'Variación '+M(plan.changeFree))
                    +row('Menor saldo proyectado',M(plan.minimum.cash),plan.minimum.date)
                    +row('Menor saldo en los primeros 90 días',M(plan.first90.cash),plan.first90.date)
                    +(plan.afterFirst?row('Menor saldo desde el primer vencimiento',M(plan.afterFirst.cash),plan.afterFirst.date):'')
                    +row('Meses con déficit',deficit.join(' · ')||'Ninguno')
                    +'<p>La proyección conserva los compromisos de ahorro y de los demás objetivos. La variación del disponible refleja el margen que queda después de esas asignaciones.</p>'
                    +plan.warnings.map(w=>'<p class="bad">'+esc(w)+'</p>').join(''))
                    +card('Comparar modalidades',comparisons+'<p>La modalidad ingresada usa los importes informados. Las demás alternativas se calculan al precio de contado como referencia matemática. Confirmá el costo de cada plazo con el comercio.</p>')
                    +(plan.schedule.length?'<details open><summary>Cronograma de cuotas</summary>'
                        +plan.schedule.map((part,index)=>row('Cuota '+(index+1),M(part.amount),part.due)).join('')+'</details>':'')
                    +'<details><summary>Flujo mensual proyectado</summary>'+plan.monthly.map(p=>row(p.month,M(p.closing),
                        'Ingresos '+M(p.income)+' · salidas '+M(p.outgoing)+' · mínimo '+M(p.minimum)+' · variación '+M(p.closing-p.baseline))).join('')+'</details>');
                document.getElementById('goal-record').hidden=!mayRecord;
                shown=mayRecord?signature:null;
                return false;
            },'Simular');
        const field=id=>document.getElementById('f-'+id);
        const toggleFields=()=>{
            const mode=field('mode').value,card=!['cash','transfer'].includes(mode);
            for(const id of ['card','total','down','downMethod','principal','count','interest','rate','fees','financeCost','firstDue','monthly','limitBasis']){
                const visible=card&&(!['down','downMethod'].includes(id)||mode==='mixed')
                    &&(!['count','monthly'].includes(id)||mode!=='single')&&(id!=='rate'||field('interest').value==='rate');
                field(id).hidden=!visible;
                field(id).previousElementSibling.hidden=!visible;
            }
        };
        document.getElementById('goal-record').onclick=()=>{
            record=true;
            document.getElementById('submit').click();
            record=false;
        };
        document.getElementById('goal-use-mixed').onclick=()=>{
            field('mode').value='mixed';
            field('mode').dispatchEvent(new Event('input',{bubbles:true}));
            field('down').focus();
        };
        document.getElementById('fields').oninput=()=>{
            if(!document.getElementById('goal-finance-preview'))return;
            shown=null;
            document.getElementById('goal-record').hidden=true;
            document.getElementById('goal-use-mixed').hidden=true;
            estimate('');
            toggleFields();
        };
        toggleFields();
    }

    function action(a,id){
        if(a==='plan-finance'){goalPurchase(id);return;}
        const s=state(),d=day(),month=d.slice(0,7);
        if(a==='plan-extra'){
            const x=s.planning?.extraExpense;
            open('Gasto extraordinario',fld('name','Concepto','text',x?.name||'','required')+amount('amount','Importe estimado',x?.amount,true)
                +date('date','Fecha prevista',x?.date)+select('active','Incluir en la simulación',[['no','Desactivado'],['yes','Sí, en escenario de gasto máximo']],x?.enabled?'yes':'no'),
                f=>update(n=>{n.planning.extraExpense={name:f.name,amount:+f.amount,date:f.date||null,enabled:f.active==='yes'};}));
        }
        if(a==='plan-raise'){
            const sources=s.incomes.fixed.flatMap(f=>(f.payouts||[]).map((p,i)=>[JSON.stringify([f.id,p.id??i]),f.name+' · día '+p.day]));
            if(!sources.length)throw Error('Cargá una fuente recurrente primero');
            open('Nuevo aumento',select('source','Vínculo y cobro',sources)+amount('amount','Aumento neto por cobro','',true)
                +date('date','Fecha de vigencia',d)+select('status','Estado',[['planned','Previsto'],['confirmed','Confirmado']]),f=>update(n=>{
                    const [targetIncomeId,payoutId]=JSON.parse(f.source);
                    if(!f.date)throw Error('Indicá la fecha de vigencia del aumento');
                    (n.incomes.salaryChanges??=[]).push({id:E.uid(),targetIncomeId,payoutId,date:f.date,status:f.status,netDelta:+f.amount});
                }));
        }
        if(a==='plan-source'){
            const previous=s.incomes.fixed.find(i=>i.id===id);
            const payouts=previous?.payouts?.length?previous.payouts:[{day:1,amount:0}];
            const configured=new Set(s.incomes.fixed.filter(i=>i.status!=='cancelled').flatMap(i=>
                (i.payouts||[]).map((p,index)=>E.recurringPayoutConcept(i,p,index))));
            const available=Object.entries(E.recurringIncomeConcepts).filter(([key])=>key!=='guardias-privadas'&&!configured.has(key));
            if(!previous&&!available.length)throw Error('Los cinco conceptos salariales ya están configurados');
            open('Fuente recurrente',(previous?row('Fuente o vínculo',previous.name||previous.id)
                :select('concept','Concepto de ingreso',available))
                +fld('institution','Institución salarial (para retenciones de grupo)','text',previous?.institution||previous?.salaryIncomeInstitution||'')
                +select('account','Destino por defecto',[['','Sin asignar'],...accounts()],s.incomes.defaultAccountTargets?.[id]??previous?.accountId)
                +payouts.map((p,index)=>fld('day'+index,'Día de cobro '+(index+1),'number',p.day,'min="1" max="31" required')
                    +amount('amount'+index,'Importe por cobro '+(index+1),p.amount,true)).join(''),f=>update(n=>{
                    const source=previous?n.incomes.fixed.find(i=>i.id===id):{id:E.uid()};
                    Object.assign(source,{name:previous?.name||E.recurringIncomeConcepts[f.concept],institution:f.institution.trim()||null,accountId:f.account||null,
                        payouts:payouts.map((p,index)=>({...p,...(f.concept?{conceptId:f.concept}:{}),day:+f['day'+index],amount:+f['amount'+index]}))});
                    if(!previous)n.incomes.fixed.push(source);
                    (n.incomes.defaultAccountTargets??={})[source.id]=f.account||null;
                }));
        }
        if(a==='plan-income'){
            const i=E.incomes(s,d,E.addDays(d,366),{includePending:true,includeSettled:true}).find(x=>x.id===id);
            if(!i)throw Error('Ocurrencia no disponible');
            open('Editar ocurrencia mensual',row('Cobrado según movimientos',M(i.collected))
                +date('date','Fecha prevista',i.date)+amount('amount','Estimación de este mes',i.estimatedAmount,true)
                +amount('invoice','Importe facturado',i.invoicedAmount)+select('status','Estado',[['expected','Estimado'],['invoiced','Facturado'],['cancelled','Cancelado']],i.status)
                +select('account','Destino este mes',[['','Predeterminado'],...accounts()],i.accountId)
                +(i.sourceId?select('defaultAccount','Destino habitual de la fuente',[['','Sin cambio'],...accounts()]):'')
                +fld('note','Nota','text',i.note||''),f=>update(n=>{
                    if(f.status==='invoiced'&&f.invoice==='')throw Error('Indicá el importe facturado de este mes');
                    const matches=n.incomes.scheduled.filter(x=>x.id===id||i.aliases?.includes(x.id));
                    const old=matches.find(x=>x.id===id)||matches.filter(x=>x.status!=='cancelled').at(-1)||matches.at(-1);
                    const entry={...old,id:old?.id||id,conceptId:i.conceptId,sourceId:i.sourceId,canonicalIncomeId:i.canonicalId===id?undefined:i.canonicalId,occurrenceMonth:i.occurrenceMonth,
                        payoutId:i.payoutId,name:i.name,amount:Number(f.amount),invoicedAmount:opt(f.invoice),date:f.date||null,status:f.status,note:f.note,monthlyEstimateConfirmed:true,cancelledDuplicate:false};
                    if(old)Object.assign(old,entry);else n.incomes.scheduled.push(entry);
                    if(f.account)entry.accountId=f.account;
                    if(old)old.accountId=f.account||undefined;
                    if(n.incomes.accountTargets)for(const key of new Set([id,...(i.aliases||[])]))delete n.incomes.accountTargets[key];
                    if(f.defaultAccount)(n.incomes.defaultAccountTargets??={})[i.sourceId]=f.defaultAccount;
                }));
        }
        if(a==='plan-guards'){
            const v=s.incomes.variableRecurring||{};
            open('Guardias y feriados',amount('shifts','Turnos normales',v.shifts)+amount('weekends','Turnos de fin de semana',v.weekends)
                +amount('hours','Horas por turno',v.hours)+amount('normal','Tarifa horaria normal',v.normalRate)+amount('weekend','Tarifa horaria de fin de semana',v.weekendRate)
                +amount('floor','Escenario conservador',v.floorEstimate)+amount('usual','Escenario habitual (opcional)',v.targetEstimate??v.target)+amount('high','Escenario optimista (opcional)',v.optimisticEstimate)
                +amount('custom','Escenario personalizado',v.customEstimate)+select('account','Destino habitual',[['','Sin asignar'],...accounts()],v.accountId)
                +select('raiseScenario','Escenario personalizado',[['no','Solo aumentos confirmados'],['yes','Incluir aumentos esperados']],s.planning?.incomeScenario?.includePlannedRaises?'yes':'no')
                +fld('holidays','Feriados (AAAA-MM-DD separados por coma)','text',(s.planning?.holidays||[]).join(', ')),f=>update(n=>{
                    (n.planning.incomeScenario??={}).includePlannedRaises=f.raiseScenario==='yes';
                    n.planning.holidays=f.holidays.split(',').map(x=>x.trim()).filter(Boolean);
                    const target=(Number(f.shifts)*Number(f.normal)+Number(f.weekends)*Number(f.weekend))*Number(f.hours);
                    if(!Number.isSafeInteger(target))throw Error('Estimación de turnos inválida');
                    n.incomes.variableRecurring={...v,shifts:+f.shifts,weekends:+f.weekends,hours:+f.hours,normalRate:+f.normal,weekendRate:+f.weekend,
                        targetEstimate:f.usual===''?target:+f.usual,customEstimate:opt(f.custom),optimisticEstimate:opt(f.high),floorEstimate:+f.floor,accountId:f.account||null};
                }));
        }
        if(a==='plan-saving'){
            const cfg=s.planning?.savings||{};
            open('Ahorro mensual',fld('start','Mes inicial','month',cfg.startMonth||month,'required')+amount('amount','Aporte mensual',cfg.monthlyAmount,true)
                +select('account','Cuenta prevista',[['','Sin asignar'],...accounts()],cfg.accountId)+fld('goal','Objetivo','text',cfg.goal||'')
                +fld('pause','Meses en pausa (AAAA-MM separados por coma)','text',(cfg.pausedMonths||[]).join(', '))
                +fld('exceptionMonth','Mes a ajustar','month',month)+amount('exception','Aporte excepcional (opcional)',cfg.monthlyOverrides?.[month]),f=>update(n=>{
                    n.planning.savings={...cfg,startMonth:f.start,monthlyAmount:+f.amount,goal:f.goal,accountId:f.account||null,pausedMonths:f.pause.split(',').map(x=>x.trim()).filter(Boolean)};
                    if(f.exceptionMonth&&f.exception!=='')(n.planning.savings.monthlyOverrides={...cfg.monthlyOverrides})[f.exceptionMonth]=+f.exception;
                }));
        }
        if(a==='plan-health'){
            const visits=Array.isArray(s.planning?.psychology)?s.planning.psychology:s.planning?.psychology?.visits||[];
            const old=visits.find(x=>x.id===id);
            open('Consulta puntual',select('kind','Modalidad',[['individual','Individual'],['couple','Pareja']],old?.visitType)+amount('amount','Precio',old?.amount,true)
                +date('date','Fecha opcional',old?.date)+select('status','Estado',[['planned','Prevista'],['optional','Tentativa'],['confirmed','Confirmada'],['realized','Realizada'],['cancelled','Cancelada']],old?.status)
                +select('budget','Presupuesto asociado',[['','Ninguno'],...E.budgetView(s,d).map(b=>[b.id,b.name])],old?.budgetId)
                +'<p>Si la consulta se realizó, confirmá su fecha. Su pago sigue pendiente hasta registrar el movimiento asociado.</p>',f=>update(n=>{
                    if(f.status==='realized'&&(!f.date||f.date>d))throw Error('Indicá la fecha efectiva de la consulta');
                    const visit={...old,id:old?.id||E.uid(),visitType:f.kind,amount:+f.amount,date:f.date||null,status:f.status,budgetId:f.budget||null};
                    n.planning.psychology={...(Array.isArray(n.planning.psychology)?{}:n.planning.psychology),visits:[...visits.filter(x=>x.id!==id),visit]};
                }));
        }
        if(a==='plan-scenario')open('Escenario de simulación',select('scenario','Escenario',[['base','Base'],['plan','Fechas planificadas'],['conservative','Conservador'],['optimistic','Optimista'],['custom','Personalizado'],['maximum','Gasto máximo']],scenarios.scenario)
            +select('months','Meses',[[12,'12'],[24,'24'],[36,'36']],scenarios.months)+select('method','Estrategia',[['avalanche','Avalancha'],['snowball','Bola de nieve']],scenarios.method)
            +amount('extra','Amortización extraordinaria mensual',scenarios.extra),async f=>{scenarios={...f,months:+f.months,extra:+f.extra};render();return true;});
        if(a==='plan-accounts'){
            const rows=P.accountProjection(s,d,E.addDays(d,90),scenarios.scenario);
            open('Flujos previstos por cuenta a 90 días',rows.map(x=>row(x.name,M(x.projected),'Saldo '+M(x.current)+' · cobros '+M(x.incoming)+' · obligaciones '+M(x.outgoing))).join(''),async()=>true,'Cerrar');
        }
        if(a==='plan-months'){
            const values=new Map();
            for(const point of E.forecast(s,d,Math.ceil(scenarios.months*31),scenarios))values.set(point.date.slice(0,7),point.cash);
            open('Saldos mensuales proyectados',[...values].slice(0,scenarios.months).map(([m,v])=>row(m,M(v))).join(''),async()=>true,'Cerrar');
        }
        if(a==='plan-card'){
            const c=s.cards.find(x=>x.id===id),debt=E.cardLedger(s,c).debt;
            const fundingOptions=E.incomes(s,E.addDays(d,1),E.addDays(d,366));
            const cutoff=c.nextDueDate||E.cardLedger(s,c).buckets.map(b=>b.due).filter(Boolean).sort()[0];
            const funding=c.settlementAccountId?E.accountBalance(s,c.settlementAccountId):E.balance(s);
            open('Conciliar y planificar tarjeta',row('Deuda calculada',M(debt))+amount('observed','Deuda informada',c.confirmedDebt)
                +select('blocked','Estado del pago',[['no','Habilitado'],['yes','Restringido por banco']],c.paymentRestriction?.active?'yes':'no')
                +date('retry','Reintento tentativo',c.paymentRestriction?.retryDate)+date('planned','Liquidación prevista',c.plannedSettlementDate)
                +select('account','Cuenta para liquidar',[['','Sin definir'],...accounts()],c.settlementAccountId)
                +select('funding','Fuente de liquidación',[['','Efectivo existente'],...fundingOptions.map(i=>[i.id,i.name+' · '+i.date]),
                    ...(c.fundingIncomeId&&!fundingOptions.some(i=>i.id===c.fundingIncomeId)?[[c.fundingIncomeId,'Cobro anterior · por verificar']]:[])],c.fundingIncomeId)
                +row('Cobertura efectiva para liquidar',M(Math.min(debt,funding)))
                +row('Vencimiento registrado',cutoff||'Por confirmar','Los vencimientos anteriores al cobro conservan respaldo en efectivo')
                +select('protect','Reserva de deuda',[['keep','Conservar reserva actual'],['full','Proteger toda la deuda']]),f=>update(n=>{
                    const card=n.cards.find(x=>x.id===id);Object.assign(card,{confirmedDebt:opt(f.observed),debtObservedDate:d,
                        paymentRestriction:{active:f.blocked==='yes',retryDate:f.retry||null},plannedSettlementDate:fundingOptions.find(i=>i.id===f.funding)?.date||f.planned||null,fundingIncomeId:f.funding||null,settlementAccountId:f.account||null});
                    const old=E.cardLedger(n,card).oldDebt;
                    if(f.protect==='full'&&old){
                        E.reserve(n,id,old,card.name);
                        const reserve=n.reserves.find(r=>r.targetId===id&&!r.released);
                        reserve.accountId=f.account||null;
                        reserve.date=d;
                    }
                }));
        }
        if(a==='plan-settle'){
            const c=s.cards.find(x=>x.id===id);
            open('Liquidar tarjeta',amount('amount','Importe confirmado',E.cardLedger(s,c).debt,true)+select('account','Cuenta de pago',accounts(),c.settlementAccountId)
                +date('date','Fecha efectiva',d),async f=>{
                    const parts=P.installments(s,c,+f.amount);
                    if(!confirm(parts.map(v=>(v.obligationId===c.id?'Saldo anterior':'Ciclo '+v.obligationId.slice(-7))+' · '+M(v.amount)).join('\n')+'\n¿Confirmás el pago efectuado?'))return false;
                    await commit(P.settle(s,id,f.account,+f.amount,f.date));return true;
                });
        }
        if(a==='plan-route'){
            const t=s.transactions.find(x=>x.id===id);
            open('Verificar transferencia',row('Importe',M(t.amount))+select('from','Origen',accounts(),t.accountId)+select('to','Destino',accounts(),t.toAccountId)
                +date('date','Fecha real',t.date)+fld('ref','Referencia local','text','','required'),async f=>{
                    await commit(P.confirmRoute(s,id,{accountId:f.from,toAccountId:f.to,date:f.date,reference:f.ref}));return true;
                });
        }
        if(a==='plan-milestone'||a==='plan-editmilestone'){
            const [goalId,mileId]=a==='plan-milestone'?[id]:JSON.parse(id);
            const g=s.goals.find(x=>x.id===goalId), old=g.paymentPlan?.find(x=>x.id===mileId);
            open(old?'Editar hito':'Agregar hito',fld('name','Nombre','text',old?.name||'','required')+amount('amount','Importe acordado',old?.amount)+date('date','Fecha prevista',old?.date)
                +select('private','Visibilidad',[['yes','Privado'],['no','Visible en informes seleccionados']],old?.private===false?'no':'yes'),f=>update(n=>{
                    const goal=n.goals.find(x=>x.id===g.id),p=(goal.paymentPlan||[]).filter(x=>x.id!==mileId);
                    const total=p.reduce((a,x)=>a+(x.amount||0),+f.amount);
                    if((goal.agreedTotal??goal.amount)!=null&&total>(goal.agreedTotal??goal.amount))throw Error('Los hitos superan el total acordado');
                    const paid=n.transactions.filter(t=>t.milestoneId===mileId&&!t.voided&&mileId).reduce((a,t)=>a+t.amount,0);
                    if(f.amount!==''&&+f.amount<paid)throw Error('El importe es menor que el pago registrado');
                    p.push({...old,id:old?.id||E.uid(),name:f.name,date:f.date||null,amount:opt(f.amount),private:f.private==='yes'});
                    goal.paymentPlan=p;
                }));
        }
        if(a==='plan-paygoal'){
            const g=s.goals.find(x=>x.id===id);
            open('Pagar hito',select('milestone','Hito',(g.paymentPlan||[]).map(m=>[m.id,m.name]))+amount('amount','Pago efectivo','',true)
                +select('account','Cuenta',accounts())+date('date','Fecha efectiva',d),f=>update(n=>{
                    const m=g.paymentPlan.find(x=>x.id===f.milestone),already=n.transactions.filter(t=>t.milestoneId===m.id&&!t.voided&&!t.historical).reduce((a,t)=>a+t.amount,0);
                    if(f.date>d||m.amount!=null&&already+(+f.amount)>m.amount)throw Error('Fecha o importe excede el hito');
                    E.addMovement(n,{type:'expense',amount:+f.amount,accountId:f.account,date:f.date,goalId:g.id,milestoneId:m.id,obligationId:g.obligationId||undefined,description:m.name});
                }));
        }
    }
    return {view,action};
}
