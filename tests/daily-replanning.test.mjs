import assert from 'node:assert/strict';
import test from 'node:test';
import * as E from '../engine.mjs';
import {prepareDailyReplan,spendingPosition} from '../daily-budget.mjs';
import {migrate} from '../planning.mjs';

const today='2026-01-06';
const food={id:'food',name:'Alimentación',period:'2026-01',spendingClass:'daily',amount:6000,maxAmount:8000,protected:true};
function fixture(){
    const s=E.empty();
    s.metadata.cutoffDate='2026-01-01';
    s.accounts=[{id:'a',name:'Cuenta ficticia',openingBalance:100000}];
    s.budgets=[food];
    s.incomes.scheduled=[{id:'next-pay',name:'Salario ficticio',date:'2026-01-11',amount:70000,accountId:'a'},
        {id:'following-pay',name:'Siguiente ingreso ficticio',date:'2026-01-20',amount:30000,accountId:'a'}];
    s.settings.essentialDaily=2000;
    return s;
}
function expense(s,id,amount,date=today,budgetId='food'){
    E.addMovement(s,{id,type:'expense',date,accountId:'a',amount,budgetId});
}
test('un exceso deja autorización en cero, conserva el signo y avisa por categorías excluidas',()=>{
    const s=fixture();
    s.budgets.push({id:'trip',name:'Gasto especial ficticio',period:'2026-01',spendingClass:'extraordinary',
        amount:3000,maxAmount:4000,protected:true});
    expense(s,'grocery',10000);
    expense(s,'trip-expense',5500,today,'trip');
    const x=spendingPosition(s,today);
    assert.equal(x.today.amount,0);
    assert.equal(x.week.max,0);
    assert.equal(x.today.rawMax,-2000);
    assert.equal(x.original.max,-2000);
    assert.equal(x.excesses.find(b=>b.name==='Gasto especial ficticio').max,1500);
    assert.equal(x.essential.liquidityShortfall,0);
    assert.equal(x.essential.budgetShortfall,10000);
});

test('la replanificación preserva el original, descuenta solo gasto posterior y rebalancea al cambiar de día',()=>{
    const s=fixture();
    expense(s,'initial',10000);
    const current=structuredClone(s);
    assert.throws(()=>prepareDailyReplan(s,today,{ideal:9000,max:91000}),/liquidez/);
    const next=prepareDailyReplan(s,today,{ideal:12000,max:18000});
    assert.deepEqual(s,current);
    assert.deepEqual(next.budgets,s.budgets);
    assert.deepEqual(next.transactions,s.transactions);
    assert.equal(spendingPosition(next,today).today.max,3600);
    assert.equal(spendingPosition(next,today).essential.available,2000);
    assert.equal(E.overview(next,today).dailyBudgetReserve,12000);
    const budgets=E.forecast(next,today,4).flatMap(d=>d.events).filter(e=>e.kind==='budget');
    assert.deepEqual(budgets.map(e=>e.amount),[12000]);
    expense(next,'after-preview',3000);
    assert.equal(spendingPosition(next,'2026-01-07').today.max,3750);
    assert.equal(spendingPosition(next,'2026-01-07').original.max,-5000);
    assert.equal(next.planning.dailyReplans[0].original.maxExcess,2000);
    expense(next,'new-excess',17000,'2026-01-07');
    const exceeded=spendingPosition(next,'2026-01-07');
    assert.equal(exceeded.replan.max,-2000);
    assert.equal(exceeded.today.max,0);
    assert.equal(exceeded.original.max,-22000);
    const copy=migrate(JSON.parse(JSON.stringify(next)));
    assert.deepEqual(copy,next);
    assert.deepEqual(copy.transactions,next.transactions);
    const revised=prepareDailyReplan(next,'2026-01-07',{ideal:7000,max:9000});
    assert.equal(revised.planning.dailyReplans[0].closed.maxExcess,2000);
    assert.equal(revised.planning.dailyReplans[0].original.maxExcess,2000);
    assert.equal(revised.planning.dailyReplans[1].original.maxExcess,22000);
});

test('un cobro anticipado y parcial termina su plan al acreditarse, sin contar la parte prevista',()=>{
    const s=fixture();
    expense(s,'initial',10000);
    const next=prepareDailyReplan(s,today,{ideal:12000,max:18000});
    E.addMovement(next,{id:'advance',type:'income',incomeId:'next-pay',accountId:'a',date:'2026-01-08',amount:20000});
    assert.ok(spendingPosition(next,'2026-01-07').replan);
    const received=spendingPosition(next,'2026-01-08');
    assert.equal(received.replan,null);
    assert.equal(received.liquidity,110000);
    assert.equal(received.today.max,0);
    assert.equal(received.next,'2026-01-11');
    assert.equal(next.planning.dailyReplans.length,1);
});

test('el esencial cuantifica la falta de efectivo por separado y nunca aumenta el límite',()=>{
    const s=fixture();
    E.reserve(s,'separate',95000,'Reserva ficticia');
    const x=spendingPosition(s,today);
    assert.equal(x.liquidity,5000);
    assert.equal(x.essential.liquidityShortfall,5000);
    assert.equal(x.essential.available,1000);
    assert.equal(x.today.max,1000);
    s.settings.essentialDaily=0;
    assert.equal(spendingPosition(s,today).today.max,x.today.max);
});

test('la liquidez protege pagos parciales, cuotas, un saldo de tarjeta y solo el efectivo del periodo',()=>{
    const s=fixture();
    s.settings.safetyBuffer=1000;
    s.loans=[{id:'bnf',name:'Préstamo ficticio',paymentSchedule:[
        {id:'loan-q',dueDate:'2026-01-12',expectedDebitDate:'2026-01-09',amount:15000}]}];
    s.obligations=[
        {id:'monthly',name:'Cargo ficticio',dueDate:'2026-01-09',amount:10000,essential:true},
        {id:'later',name:'Cuota posterior ficticia',dueDate:'2026-01-15',amount:25000,essential:true,accountId:'a',fundingIncomeId:'next-pay'}
    ];
    s.cards=[{id:'old-card',name:'Tarjeta ficticia',currentDebt:10000,nextDueDate:'2026-01-10',creditLimit:30000}];
    E.reserve(s,'loan-q',15000,'Respaldo de cuota ficticia');
    E.reserve(s,'old-card',10000,'Respaldo de tarjeta ficticia');
    E.reserve(s,'other',4000,'Fondo no disponible');
    const original=spendingPosition(s,today);
    assert.equal(original.liquidity,60000);
    assert.equal(original.plannedDebts.find(p=>p.id==='later').allocated,25000);
    for(const [id,obligationId,amount] of [['partial','loan-q',5000],['charge','monthly',10000],['card','old-card',10000]]){
        if(id==='card'){
            s.transactions.push({id,obligationId,cardId:'old-card',cardAction:'payment',type:'expense',accountId:'a',amount,date:today});
        }else E.addMovement(s,{id,obligationId,type:'expense',accountId:'a',amount,date:today});
    }
    E.addMovement(s,{id:'anticipated-posting',type:'income',date:'2026-01-10',accountId:'a',amount:70000});
    const after=spendingPosition(s,today);
    assert.equal(after.liquidity,original.liquidity);
    assert.equal(after.upcomingObligations.find(o=>o.id==='loan-q').remaining,10000);
    assert.equal(after.upcomingObligations.some(o=>o.id==='monthly'),false);
});

test('el descuento bancario ya asentado elimina la cuota sin restar dos veces el saldo corriente',()=>{
    const s=fixture();
    s.loans=[{id:'bnf',name:'Préstamo ficticio',paymentSchedule:[{id:'loan-q',dueDate:'2026-01-09',amount:15000}]}];
    E.addMovement(s,{id:'net-bank',type:'income',date:today,accountId:'a',amount:55000});
    const initial=spendingPosition(s,today);
    const next=E.recordSalary(s,{incomeId:'next-pay',existingMovementId:'net-bank'},[{obligationId:'loan-q',amount:15000}]);
    const after=spendingPosition(next,today);
    assert.equal(E.balance(next),E.balance(s));
    assert.equal(after.liquidity-initial.liquidity,15000);
    assert.equal(after.upcomingObligations.some(o=>o.id==='loan-q'),false);
    assert.equal(after.next,'2026-01-20');
});

test('el plan vigente atraviesa fin de mes sin cambiar límites mensuales',()=>{
    const s=fixture();
    s.incomes.scheduled=[{id:'next-pay',date:'2026-02-05',amount:75000,accountId:'a'}];
    expense(s,'late-month',8500,'2026-01-30');
    const next=prepareDailyReplan(s,'2026-01-30',{ideal:14000,max:18000});
    expense(next,'next-month',3000,'2026-02-02','food:2026-02');
    const position=spendingPosition(next,'2026-02-02');
    assert.equal(position.remainingDays,3);
    assert.equal(position.replan.max,15000);
    assert.equal(position.today.max,5000);
    assert.equal(position.original.max,5000);
    assert.equal(spendingPosition(next,'2026-02-05').replan,null);
});
