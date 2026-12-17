import * as E from './engine.mjs';
import * as F from './finance.mjs';
import * as P from './planning.mjs';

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
        const plan=P.debtPlan(s,d,scenarios.method,scenarios.extra);
        const funding=low.cash<scenarios.extra?'La proyección no respalda el aporte extraordinario con los fondos protegidos.':'';
        const risk=funding?'<p class="bad">'+funding+'</p>':'';
        const visits=Array.isArray(s.planning?.psychology)?s.planning.psychology:s.planning?.psychology?.visits||[];
        return card('Planificación',row('Saldo bancario',M(v.balance))+row('Dinero libre después de compromisos',M(v.raw))
            +row('Asignado hasta el próximo cobro',M(v.commitments+v.budgetReserve+v.virtual+v.cardReserve),v.horizon)
            +row('Menor saldo proyectado a 90 días',M(low.cash),low.date)+btn('Cambiar escenario','plan-scenario')
            +btn('Proyección mensual','plan-months')+btn('Flujos por cuenta','plan-accounts')+btn('Ahorro mensual','plan-saving')+btn('Programar consulta','plan-health')
            +btn('Configurar guardias y feriados','plan-guards')+btn('Aumentos previstos','plan-raise')+btn('Gasto extraordinario o vehículo','plan-extra')+btn('Nueva fuente recurrente','plan-source'))
            +card('Consultas puntuales',visits.map(x=>row(x.visitType==='couple'?'Consulta de pareja':'Consulta individual',
                M(x.amount??0),x.date||'Sin fecha')+btn('Editar consulta','plan-health',x.id)).join('')||'<p>Sin consultas programadas.</p>')
            +card('Plan libre de deudas',risk+(plan.warning?row('Datos pendientes',plan.warning):
                row('Cancelación estimada',plan.end)+row('Meses ahorrados',plan.saved??'Por determinar')
                +'<p>Simulación con cuota liberada reinvertida. Confirmá liquidación y comisiones de prepago.</p>'
                +'<div aria-label="Saldo simulado">'+plan.points.filter((_,i)=>i%12===0||i===plan.points.length-1).map(n=>
                    '<meter min="0" max="'+(plan.points[0]||1)+'" value="'+n+'"></meter> '+M(n)).join('<br>')+'</div>'));
    }
    function action(a,id){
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
            open('Fuente recurrente',fld('name','Fuente o vínculo','text','','required')+amount('amount','Importe por cobro','',true)
                +fld('day','Día del mes','number',1,'min="1" max="31" required')+select('account','Destino por defecto',[['','Sin asignar'],...accounts()]),f=>update(n=>{
                    n.incomes.fixed.push({id:E.uid(),name:f.name,payouts:[{day:Number(f.day),amount:Number(f.amount)}],accountId:f.account||null});}));
        }
        if(a==='plan-income'){
            const i=E.incomes(s,d,E.addDays(d,366),{includePending:true,includeSettled:true}).find(x=>x.id===id);
            if(!i)throw Error('Ocurrencia no disponible');
            open('Editar ocurrencia mensual',row('Cobrado según movimientos',M(i.collected))
                +date('date','Fecha prevista',i.date)+amount('amount','Estimación de este mes',i.estimatedAmount,true)
                +amount('invoice','Importe facturado',i.invoicedAmount)+select('status','Estado',[['expected','Estimado'],['invoiced','Facturado pendiente'],['cancelled','Cancelado']],i.status)
                +select('account','Destino este mes',[['','Predeterminado'],...accounts()],i.accountId)
                +(i.sourceId?select('defaultAccount','Destino habitual de la fuente',[['','Sin cambio'],...accounts()]):'')
                +fld('note','Nota','text',i.note||''),f=>update(n=>{
                    const old=n.incomes.scheduled.find(x=>x.id===id),entry={...old,id,sourceId:i.sourceId,occurrenceMonth:i.occurrenceMonth,
                        payoutId:i.payoutId,name:i.name,amount:Number(f.amount),invoicedAmount:opt(f.invoice),date:f.date||null,status:f.status,note:f.note};
                    if(old)Object.assign(old,entry);else n.incomes.scheduled.push(entry);
                    if(f.account)entry.accountId=f.account;
                    if(old)old.accountId=f.account||undefined;
                    if(n.incomes.accountTargets)delete n.incomes.accountTargets[id];
                    if(f.defaultAccount)(n.incomes.defaultAccountTargets??={})[i.sourceId]=f.defaultAccount;
                }));
        }
        if(a==='plan-guards'){
            const v=s.incomes.variableRecurring||{};
            open('Guardias y feriados',amount('shifts','Turnos normales',v.shifts)+amount('weekends','Turnos de fin de semana',v.weekends)
                +amount('hours','Horas por turno',v.hours)+amount('normal','Tarifa horaria normal',v.normalRate)+amount('weekend','Tarifa horaria de fin de semana',v.weekendRate)
                +amount('floor','Escenario conservador',v.floorEstimate)+select('account','Destino habitual',[['','Sin asignar'],...accounts()],v.accountId)
                +fld('holidays','Feriados (AAAA-MM-DD separados por coma)','text',(s.planning?.holidays||[]).join(', ')),f=>update(n=>{
                    n.planning.holidays=f.holidays.split(',').map(x=>x.trim()).filter(Boolean);
                    const target=(Number(f.shifts)*Number(f.normal)+Number(f.weekends)*Number(f.weekend))*Number(f.hours);
                    if(!Number.isSafeInteger(target))throw Error('Estimación de turnos inválida');
                    n.incomes.variableRecurring={...v,shifts:+f.shifts,weekends:+f.weekends,hours:+f.hours,normalRate:+f.normal,weekendRate:+f.weekend,
                        targetEstimate:target,floorEstimate:+f.floor,accountId:f.account||null};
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
                +date('date','Fecha opcional',old?.date)+select('status','Estado',[['planned','Prevista'],['optional','Opcional'],['confirmed','Confirmada'],['cancelled','Cancelada']],old?.status)
                +select('budget','Presupuesto asociado',[['','Ninguno'],...E.budgetView(s,d).map(b=>[b.id,b.name])],old?.budgetId),f=>update(n=>{
                    const visit={...old,id:old?.id||E.uid(),visitType:f.kind,amount:+f.amount,date:f.date||null,status:f.status,budgetId:f.budget||null};
                    n.planning.psychology={...(Array.isArray(n.planning.psychology)?{}:n.planning.psychology),visits:[...visits.filter(x=>x.id!==id),visit]};
                }));
        }
        if(a==='plan-scenario')open('Escenario de simulación',select('scenario','Escenario',[['base','Base'],['plan','Fechas planificadas'],['conservative','Conservador'],['optimistic','Optimista'],['maximum','Gasto máximo']],scenarios.scenario)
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
            const nextIncome=E.incomes(s,d,E.addDays(d,62)).find(i=>i.date>d&&i.sourceId);
            const cutoff=c.nextDueDate||E.cardLedger(s,c).buckets.map(b=>b.due).filter(Boolean).sort()[0];
            const funding=c.settlementAccountId?E.accountBalance(s,c.settlementAccountId):E.balance(s);
            open('Conciliar y planificar tarjeta',row('Deuda calculada',M(debt))+amount('observed','Deuda informada',c.confirmedDebt)
                +select('blocked','Estado del pago',[['no','Habilitado'],['yes','Restringido por banco']],c.paymentRestriction?.active?'yes':'no')
                +date('retry','Reintento tentativo',c.paymentRestriction?.retryDate)+date('planned','Liquidación prevista',c.plannedSettlementDate)
                +select('account','Cuenta para liquidar',[['','Sin definir'],...accounts()],c.settlementAccountId)
                +select('timing','Fecha del plan',[['manual','Usar fecha indicada'],...(nextIncome?[['salary','Próximo salario previsto · '+nextIncome.date]]:[])])
                +row('Cobertura efectiva para liquidar',M(Math.min(debt,funding)))
                +(nextIncome?row('Próximo salario previsto',M(nextIncome.remaining),cutoff&&nextIncome.date>cutoff?'Posterior al vencimiento · riesgo de mora':nextIncome.date+' · sujeto a acreditación'):'')
                +select('protect','Reserva de deuda',[['keep','Conservar reserva actual'],['full','Proteger toda la deuda']]),f=>update(n=>{
                    const card=n.cards.find(x=>x.id===id);Object.assign(card,{confirmedDebt:opt(f.observed),debtObservedDate:d,
                        paymentRestriction:{active:f.blocked==='yes',retryDate:f.retry||null},plannedSettlementDate:f.timing==='salary'?nextIncome?.date:f.planned||null,settlementAccountId:f.account||null});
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
