import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.mjs';
import {settle,migrate} from '../planning.mjs';
import {quoteGoalPurchase,buildGoalPurchase} from '../goal-finance.mjs';
import {budgetDeletionBlocked} from '../budget-policy.mjs';

const date='2026-01-08';
function book(){
    const s=E.empty();
    s.metadata.cutoffDate='2026-01-01';
    s.accounts=[{id:'a',name:'Cuenta ficticia',openingBalance:300000}];
    s.cards=[{id:'c',name:'Tarjeta ficticia',currentDebt:100000,creditLimit:500000,closingDay:20,dueDay:5}];
    s.budgets=[{id:'food',name:'Alimentación',amount:40000,period:'2026-01',protected:true}];
    return s;
}
test('liquida deuda anterior, compra nueva, anula su liquidación y anula la compra',()=>{
    const opened=settle(book(),'c','a',100000,'2026-01-07'), previous=structuredClone(opened.transactions[0]);
    E.addMovement(opened,{id:'buy',type:'expense',cardAction:'purchase',cardId:'c',date,amount:25000,budgetId:'food'});
    const paid=settle(opened,'c','a',25000,date), payment=paid.transactions.at(-1);
    assert.throws(()=>E.undo(paid,'buy'),new RegExp(payment.id));
    E.undo(paid,payment.id);
    E.undo(paid,'buy');
    assert.deepEqual(paid.transactions[0],previous);
    assert.equal(E.balance(paid),200000);
    assert.equal(E.cardLedger(paid,paid.cards[0]).available,500000);
    assert.equal(E.spent(paid,paid.budgets[0]),0);
    assert.deepEqual(migrate(JSON.parse(JSON.stringify(paid))),paid);
});

test('un pago de otro ciclo y los movimientos históricos no bloquean la compra',()=>{
    const s=book();
    E.addMovement(s,{id:'jan',type:'expense',cardAction:'purchase',cardId:'c',date,amount:25000});
    E.addMovement(s,{id:'feb',type:'expense',cardAction:'purchase',cardId:'c',date:'2026-01-25',amount:30000});
    E.addMovement(s,{id:'pay-jan',type:'expense',date:'2026-02-03',accountId:'a',obligationId:'card-cycle:c:2026-01',amount:25000});
    s.transactions.push({id:'old',purchaseId:'feb',type:'income',amount:3000,historical:true},{id:'void',purchaseId:'feb',voided:true});
    E.undo(s,'feb');
    assert.equal(s.transactions.find(t=>t.id==='pay-jan').voided,undefined);
    assert.equal(E.balance(s),275000);
});

test('las cuotas respetan los pagos asignados y los reintegros directos',()=>{
    const s=settle(book(),'c','a',100000,'2026-01-07');
    s.goals=[{id:'g',name:'Objetivo ficticio',amount:30000}];
    const bought=buildGoalPurchase(s,quoteGoalPurchase(s,{goalId:'g',mode:'installments',cashPrice:30000,total:33000,
        count:3,cardId:'c',accountId:'a',date,firstDue:'2026-02-05'}));
    const buy=bought.transactions.at(-1);
    const paid=settle(bought,'c','a',11000,'2026-02-05');
    assert.throws(()=>E.undo(paid,buy.id),/vinculados/);
    E.undo(paid,paid.transactions.at(-1).id);
    E.addMovement(paid,{id:'refund',type:'income',cardAction:'refund',cardId:'c',purchaseId:buy.id,
        accountId:'a',date:'2026-02-06',refundDestination:'bank',amount:2000});
    assert.throws(()=>E.undo(paid,buy.id),/refund/);
    E.undo(paid,'refund');E.undo(paid,buy.id);
    assert.equal(E.balance(paid),200000);
    assert.equal(E.cardLedger(paid,paid.cards[0]).debt,0);
});

test('un pago heredado sin destino identifica la asignación que requiere revisión',()=>{
    const s=book();
    E.addMovement(s,{id:'buy',type:'expense',cardAction:'purchase',cardId:'c',date,amount:25000});
    s.transactions.push({id:'pago-heredado',cardId:'c',cardAction:'payment',date,type:'expense',accountId:'a',amount:110000});
    assert.throws(()=>E.undo(s,'buy'),/Revisá.*pago-heredado/);
});

test('archivar una excepción no regenera el mes y archivar la serie libera reservas sin tocar obligaciones',()=>{
    const s=book();
    s.budgets.push({id:'feb',seriesId:'food',name:'Excepción ficticia',period:'2026-02',oneOff:true,archived:true,amount:10000,protected:true});
    E.reserve(s,'food',50000,'Reserva ficticia');
    s.obligations=[{id:'bill',name:'Obligación real ficticia',dueDate:date,budgetId:'food',amount:10000,essential:true}];
    E.addMovement(s,{id:'expense',type:'expense',accountId:'a',date,amount:15000,budgetId:'food'});
    assert.equal(E.budgetView(s,'2026-02-10').length,0);
    assert.equal(E.budgetView(s,'2026-03-10').length,1);
    s.planning={archivedBudgetSeries:{food:'2026-01'}};
    assert.equal(E.overview(s,date).budgetReserve,0);
    assert.equal(E.overview(s,date).virtual,0);
    assert.equal(E.overview(s,date).commitments,10000);
    assert.equal(E.forecast(s,date,30).reduce((n,p)=>n+p.minus,0),10000);
    assert.equal(E.balance(s),285000);
    const restored=migrate(JSON.parse(JSON.stringify(s)));
    assert.equal(E.spent(restored,s.budgets[0]),15000);
    assert.deepEqual(restored.planning,s.planning);
    delete restored.planning.archivedBudgetSeries.food;
    assert.equal(E.budgetView(restored,'2026-03-10').length,1);
});

test('solo se elimina una partida sin referencias, incluso si los vínculos son históricos',()=>{
    const s=book(), b=s.budgets[0];
    assert.equal(budgetDeletionBlocked(s,b),false);
    s.transactions=[{id:'legacy',type:'expense',historical:true,budgetId:'food:2026-02',amount:1000}];
    assert.equal(budgetDeletionBlocked(s,b),true);
    s.transactions=[];
    s.planning={dailyBudgets:{'2026-01':{budgetIds:['food']}}};
    assert.equal(budgetDeletionBlocked(s,b),true);
});
