import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.mjs';
import {editMovement} from '../finance.mjs';
import {spendingPosition} from '../daily-budget.mjs';
import {migrate,settle} from '../planning.mjs';

const date='2026-12-09';
function fixture(){
    const s=E.empty();
    s.metadata.cutoffDate='2026-12-01';
    s.accounts=[{id:'a',name:'Cuenta ficticia',openingBalance:5000000}];
    s.incomes.scheduled=[{id:'pay',date:'2026-12-19',name:'Cobro ficticio',amount:1000000}];
    s.budgets=[{id:'food',name:'Alimentación',period:'2026-12',amount:1000000,maxAmount:1300000,protected:true},
        {id:'sub',name:'Ocio',period:'2026-12',amount:160000,maxAmount:200000,protected:true}];
    s.transactions=[{id:'early',type:'expense',accountId:'a',date,createdAt:'2026-12-09T09:00:00-03:00',budgetId:'food',amount:600000},
        {id:'late',type:'expense',accountId:'a',date,createdAt:'2026-12-09T11:00:00-03:00',budgetId:'food',amount:200000}];
    s.planning={dailyBudgets:{'2026-12':{ideal:2000000,max:2400000,asOf:date,remaining:true,endMode:'income',
        createdAt:'2026-12-09T10:00:00-03:00',baselineVersion:2,spentAtPlan:600000,baselineMovements:[{id:'early',amount:600000}],
        budgetIds:['food']}}};
    return s;
}

test('caso de aceptación exacto, con dos compras del mismo día y límites por categoría inferiores al conjunto',()=>{
    const x=spendingPosition(fixture(),date);
    assert.deepEqual([x.remainingDays,x.weekDays],[10,5]);
    assert.deepEqual([x.budgetIdeal,x.budgetMax,x.totals.consumed],[1800000,2200000,200000]);
    assert.deepEqual([x.today.ideal,x.today.max,x.week.ideal,x.week.max],[180000,220000,900000,1100000]);
    assert.equal(x.today.spent,800000);
    assert.equal(x.week.spent,800000);
});

test('corrige o anula gastos anteriores y posteriores por su diferencia contra la captura',()=>{
    const s=fixture();
    const changed=editMovement(s,'early',{amount:650000});
    assert.equal(spendingPosition(changed,date).totals.consumed,250000);
    const corrected=editMovement(changed,'late',{amount:160000});
    assert.equal(spendingPosition(corrected,date).totals.consumed,210000);
    E.undo(corrected,'late');
    assert.equal(spendingPosition(corrected,date).totals.consumed,50000);
    E.undo(corrected,'early');
    assert.equal(spendingPosition(corrected,date).totals.consumed,-600000);
    assert.deepEqual(corrected.planning.dailyBudgets['2026-12'].baselineMovements,[{id:'early',amount:600000}]);
});

test('sin presupuesto solo cuenta la categoría cotidiana elegible; pagos y compras no se duplican',()=>{
    const s=fixture();
    s.cards=[{id:'c',name:'Tarjeta ficticia',currentDebt:0,creditLimit:500000,closingDay:20,dueDay:5}];
    E.addMovement(s,{type:'expense',accountId:'a',date,amount:25000,category:'TRÁMITES'});
    E.addMovement(s,{type:'expense',accountId:'a',date,amount:25000,category:'Ocio'});
    E.addMovement(s,{type:'expense',accountId:'a',date,amount:25000,category:'Alimentación',cardAction:'purchase',cardId:'c'});
    s.obligations=[{id:'rent',name:'Obligación ficticia',amount:45000,essential:true,dueDate:'2026-12-11'}];
    E.reserve(s,'rent',45000,'Fondo ficticio');
    const x=spendingPosition(s,date);
    assert.equal(x.totals.consumed,225000);
    E.addMovement(s,{type:'expense',accountId:'a',date,amount:45000,obligationId:'rent'});
    const paid=settle(s,'c','a',25000,date);
    assert.equal(spendingPosition(paid,date).totals.consumed,x.totals.consumed);
    assert.equal(spendingPosition(paid,date).liquidity,x.liquidity);
    assert.equal(E.reserved(paid,'rent'),0);
});

test('la liquidez protegida pone un solo tope antes de repartir',()=>{
    const s=fixture();
    E.reserve(s,'savings-other',3300000,'Otra reserva ficticia');
    const x=spendingPosition(s,date);
    assert.equal(x.liquidity,740000);
    assert.equal(x.today.ideal,74000);
    assert.equal(x.today.max,74000);
    assert.equal(x.week.max,370000);
    assert.equal(E.overview(s,date).dailyBudgetReserve,1800000);
});

test('cambiar de semana redistribuye el mismo restante sin volver a descontar',()=>{
    const s=fixture();
    const monday=spendingPosition(s,'2026-12-14');
    assert.equal(monday.week.spent,0);
    assert.equal(monday.weekDays,5);
    assert.equal(monday.today.max,440000);
    assert.equal(monday.week.max,2200000);
    assert.equal(monday.budgetIdeal,1800000);
});

test('revalida una línea V2.5.1 aunque esté marcada y conserva datos al importar',()=>{
    const s=fixture(),plan=s.planning.dailyBudgets['2026-12'];
    delete plan.baselineVersion;
    delete plan.baselineMovements;
    plan.includedMovementIds=['early'];
    s.planning.remainingBudgetMigrationV251=true;
    const valid=migrate(s),copy=migrate(JSON.parse(JSON.stringify(valid)));
    assert.equal(spendingPosition(valid,date).today.max,220000);
    assert.deepEqual(valid,copy);
    assert.deepEqual(valid.transactions,s.transactions);
    assert.equal(E.balance(valid),E.balance(s));
    assert.equal(valid.planning.dailyBudgets['2026-12'].consumedAfterPlan,200000);

    delete plan.createdAt;
    delete plan.includedMovementIds;
    const ambiguous=migrate(s);
    assert.equal(spendingPosition(ambiguous,date).today.amount,null);
    assert.equal(ambiguous.planning.dailyBudgets['2026-12'].baselineReview,true);
    assert.deepEqual(ambiguous.planning.dailyBudgets['2026-12'].baselineMovements,[]);
    assert.deepEqual(migrate(ambiguous),ambiguous);
});
