import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.mjs';
import {editMovement,undoMovementEdit,chargeSubscription} from '../finance.mjs';
import {spendingPosition} from '../daily-budget.mjs';
import {migrate} from '../planning.mjs';

const monday='2026-01-05', tuesday='2026-01-06';
function sample(){
    const s=E.empty();
    s.metadata.cutoffDate='2026-01-01';
    s.accounts=[{id:'a',openingBalance:150000,name:'Cuenta A ficticia'},{id:'b',openingBalance:20000,name:'Cuenta B ficticia'}];
    s.incomes.scheduled=[{id:'pay',date:'2026-01-12',amount:500000}];
    s.budgets=[{id:'food',name:'Alimentación',period:'2026-01',amount:35000,idealAmount:35000,maxAmount:70000,protected:true}];
    return s;
}
function post(s,patch){
    E.addMovement(s,{type:'expense',date:monday,accountId:'a',amount:5000,budgetId:'food',...patch});
    return s.transactions.at(-1);
}
const emptyCard={id:'c',name:'Tarjeta ficticia',currentDebt:0,creditLimit:80000,closingDay:20,dueDay:5};

test('corrige 5.000 a 10.450, conserva el ID y permite revertir tras reimportar',()=>{
    const s=sample();
    const t=post(s,{id:'gasto',category:'Alimentación'});
    const edited=editMovement(s,t.id,{amount:10450,description:'Corrección ficticia',category:'Otros',accountId:'b',budgetId:null, date:tuesday});
    assert.equal(edited.transactions.length,1);
    assert.equal(edited.transactions[0].id,t.id);
    assert.equal(E.balance(edited),E.balance(s)-5450);
    assert.equal(E.accountBalance(edited,'a'),150000);
    assert.equal(E.accountBalance(edited,'b'),9550);
    assert.equal(edited.transactions[0].edits[0].before.amount,5000);
    assert.equal(edited.transactions[0].originalCategory,'Alimentación');
    const restored=migrate(JSON.parse(JSON.stringify(edited)));
    const undone=undoMovementEdit(restored,t.id);
    assert.equal(E.balance(undone),E.balance(s));
    assert.equal(undone.transactions[0].edits.length,2);
    assert.equal(undone.transactions[0].amount,5000);
    assert.equal(undone.transactions[0].category,'Alimentación');
});

test('una compra corregida y su reintegro conservan referencias y límites',()=>{
    const s=sample();s.cards=[emptyCard];
    const buy=post(s,{id:'compra',cardAction:'purchase',cardId:'c',amount:20000});
    E.addMovement(s,{id:'reintegro',type:'income',amount:5000,date:tuesday,purchaseId:buy.id,
        cardAction:'refund',cardId:'c',refundDestination:'card'});
    assert.throws(()=>editMovement(s,buy.id,{amount:4000},{confirmLinks:true}),/reintegros/);
    const c=editMovement(s,buy.id,{amount:25000},{confirmLinks:true});
    assert.equal(E.balance(c),E.balance(s));
    assert.equal(E.cardLedger(c,emptyCard).debt,20000);
    assert.equal(c.transactions[1].purchaseId,buy.id);
    assert.throws(()=>editMovement(c,'reintegro',{amount:26000},{confirmLinks:true}),/superior/);
    const refund=editMovement(c,'reintegro',{amount:6000},{confirmLinks:true});
    assert.equal(E.cardLedger(refund,emptyCard).debt,19000);
});

test('corrige y revierte un lote salarial como unidad y protege su periodo',()=>{
    const s=sample();
    s.obligations=[{id:'loan',amount:10000,dueDate:monday,automatic:true}];
    const added=E.recordSalary(s,{amount:40000,date:monday,accountId:'a'},[{obligationId:'loan',amount:10000}]);
    const [income,withholding]=added.transactions;
    const corrected=editMovement(added,income.id,{date:tuesday,accountId:'b'},{confirmLinks:true});
    assert.equal(E.balance(corrected),E.balance(added));
    assert.deepEqual(corrected.transactions.map(t=>[t.id,t.accountId,t.date]),[[income.id,'b',tuesday],[withholding.id,'b',tuesday]]);
    assert.equal(corrected.transactions[0].edits[0].correctionId,corrected.transactions[1].edits[0].correctionId);
    const undone=undoMovementEdit(corrected,withholding.id);
    assert.deepEqual(undone.transactions.map(t=>[t.accountId,t.date]),[['a',monday],['a',monday]]);
    assert.throws(()=>editMovement(added,income.id,{date:'2026-02-01'},{confirmLinks:true}),/mismo mes/);
    assert.throws(()=>editMovement(added,income.id,{amount:5000},{confirmLinks:true}),/descuadrado/);
});

test('preserva los términos de promociones, suscripciones y conciliaciones',()=>{
    const s=sample();
    s.subscriptions=[{id:'sub',name:'Cargo ficticio',amount:4000}];
    const charged=chargeSubscription(s,'sub',{date:monday,amount:4000,accountId:'a'});
    const original=charged.transactions[0];
    const next=editMovement(charged,original.id,{amount:5000},{confirmLinks:true});
    assert.equal(original.subscriptionPeriod,next.transactions[0].subscriptionPeriod);
    assert.equal(next.transactions[0].subscriptionId,'sub');
    const promo=post(next,{promotionId:'ficticia',promoAction:'purchase',discountAmount:300});
    assert.throws(()=>editMovement(next,promo.id,{amount:7000},{confirmLinks:true}),/protegidos/);
    assert.equal(editMovement(next,promo.id,{category:'Otros'},{confirmLinks:true}).transactions.at(-1).discountAmount,300);
    const inferred=post(next,{type:'transfer',toAccountId:'b',verificationStatus:'inferred_not_confirmed'});
    assert.throws(()=>editMovement(next,inferred.id,{description:'Dato'}),/no admite/);
    assert.throws(()=>editMovement(next,post(next,{adjustment:true}).id,{description:'Dato'}),/no admite/);
});

test('distribuye el ideal y máximo entre días, y redistribuye el sobrante al cambiar de día',()=>{
    const s=sample();
    const initial=spendingPosition(s,monday);
    assert.equal(initial.today.amount,10000);
    assert.equal(initial.week.amount,70000);
    post(s,{amount:3000});
    const after=spendingPosition(s,monday);
    assert.equal(after.today.amount,9571);
    assert.equal(after.week.amount,66997);
    assert.equal(after.today.spent,3000);
    const next=spendingPosition(s,tuesday);
    assert.equal(next.today.amount,11166);
    assert.equal(next.week.amount,66996);
    assert.equal(next.week.spent,3000);
    assert.equal(next.today.spent,0);
    assert.equal(next.next,'2026-01-12');
});

test('obligación provisionada y transferencia dejan intacto el margen cotidiano',()=>{
    const s=sample();
    s.obligations=[{id:'rent',date:monday,dueDate:'2026-01-08',essential:true,amount:30000}];
    E.reserve(s,'rent',30000,'Reserva ficticia');
    const before=spendingPosition(s,monday);
    post(s,{amount:30000,budgetId:null,obligationId:'rent'});
    post(s,{amount:20000,type:'transfer',toAccountId:'b',budgetId:null});
    const after=spendingPosition(s,monday);
    assert.equal(after.liquidity,before.liquidity);
    assert.equal(after.today.amount,before.today.amount);
    assert.equal(after.today.spent,0);
});

test('un pago de tarjeta libera respaldo sin volver a consumir presupuesto',()=>{
    const s=sample();s.cards=[emptyCard];
    const t=post(s,{amount:7200,cardAction:'purchase',cardId:'c'});
    const before=spendingPosition(s,monday);
    assert.equal(before.today.spent,7200);
    post(s,{amount:7200,budgetId:'food',obligationId:'card-cycle:c:'+t.cardCycle});
    const after=spendingPosition(s,monday);
    assert.equal(after.today.spent,7200);
    assert.equal(before.liquidity,after.liquidity);
    assert.equal(before.budgetMax,after.budgetMax);
});

test('mantiene déficits visibles, no incluye el ingreso futuro y conserva reservas',()=>{
    const s=sample();
    s.settings.safetyBuffer=1000;
    E.reserve(s,'protegido',180000,'Otro fondo ficticio');
    const x=spendingPosition(s,monday);
    assert.equal(x.liquidity,-11000);
    assert.equal(x.today.amount,0);
    assert.equal(x.today.rawMax,-11000);
    assert.equal(x.today.tone,'bad');
    assert.equal(x.next,'2026-01-12');
    assert.equal(E.balance(s),170000);
});

test('distingue semana y mes, usa excepción mensual y expone la hipótesis sin cobro',()=>{
    const s=sample();s.incomes.scheduled=[];
    const feb={id:'food-feb',spendingClass:'daily',seriesId:'food',period:'2026-02',amount:4000,idealAmount:4000,maxAmount:8000,oneOff:true,monthOverride:true};
    s.budgets.push(feb);
    post(s,{amount:4000,date:'2026-01-30'});
    const sun=spendingPosition(s,'2026-02-01');
    const mon=spendingPosition(s,'2026-02-02');
    assert.ok(sun.fallback&&mon.fallback);
    assert.equal(sun.budgetMax,8000);
    assert.equal(sun.week.spent,4000);
    assert.equal(mon.week.spent,0);
    assert.equal(mon.through,'2026-02-28');
});
