import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.mjs';
import * as F from '../finance.mjs';
import * as P from '../planning.mjs';
import {reportSections,createPDF} from '../reports.mjs';

const day='2026-01-01';
function book(){
    const s=E.empty();s.metadata.cutoffDate=day;
    s.accounts=[{id:'a',name:'Cuenta ficticia A',openingBalance:100000},{id:'b',name:'Cuenta ficticia B',openingBalance:0}];return s;
}
test('factura cero, excepción individual, destinos, cobro parcial y feriados',()=>{
    const s=book();s.incomes.fixed=[{id:'f',name:'IPS',payouts:[{day:10,amount:100},{day:20,amount:200,accountId:'b'}]}];
    s.incomes.defaultAccountTargets={f:'a'};
    s.incomes.variableRecurring={floorEstimate:30,targetEstimate:80,monthlyInvoices:{'2026-01':0}};
    s.planning={holidays:['2026-01-30']};
    s.incomes.scheduled=[{id:'enero',sourceId:'f',payoutIndex:0,amount:100,invoicedAmount:120,date:'2026-01-12',accountId:'b'}];
    E.addMovement(s,{type:'income',amount:50,date:'2026-01-12',incomeId:'f:2026-01:0',accountId:'b'});
    const list=E.incomes(s,day,'2026-02-28',{includeSettled:true});
    assert.equal(list.length,6);
    assert.deepEqual(list.slice(0,3).map(i=>[i.remaining,i.accountId,i.date]),[[70,'b','2026-01-12'],[200,'b','2026-01-20'],[0,undefined,'2026-01-29']]);
    assert.equal(list[3].amount,100);assert.equal(list[3].accountId,'a');
    assert.equal(E.balance(s),100050);
});
test('retención contractual conserva vencimiento y deja exactamente el neto en la cuenta',()=>{
    const s=book();s.incomes.fixed=[{id:'f',name:'MSPBS vínculo 1',payouts:[{day:15,amount:90000}]}];
    s.obligations=[{id:'cuota',dueDate:'2026-01-05',amount:30000,essential:true,automatic:true,collectionMode:'salary_withheld_at_credit',salarySourceId:'f'}];
    assert.equal(E.overview(s,day).commitments,30000);
    const flow=E.forecast(s,day,20);assert.equal(flow[4].bankOut,30000);assert.equal(flow[14].minus,0);
    const debits=[{obligationId:'cuota',amount:30000}];
    for(const [amount,amountMode] of [[60000,'net'],[90000,'gross']]){
        const next=E.recordSalary(s,{amount,amountMode,date:'2026-01-15',accountId:'a',sourceId:'f',incomeId:'f:2026-01:0'},debits);
        assert.equal(E.balance(next),160000);assert.equal(next.transactions[0].amount,90000);
        assert.equal(E.obligations(next,'2026-01-31').length,0);
    }
    const late=E.recordSalary(s,{amount:60000,date:'2026-02-04',sourceId:'f',accountId:'a'},debits);
    assert.equal(E.paid(late,'cuota'),30000);
    assert.equal(late.obligations[0].dueDate,'2026-01-05');
});
test('ajuste legado y liquidación múltiple preservan deuda, gasto y saldo',()=>{
    const s=book();s.cards=[{id:'c',currentDebt:100,closingDay:15,dueDay:5,creditLimit:9000}];
    E.addMovement(s,{type:'expense',amount:50,cardId:'c',cardAction:'purchase',date:'2026-01-10',budgetId:'b',reconciliationOnly:true});
    E.addMovement(s,{type:'expense',amount:75,cardId:'c',cardAction:'purchase',date:'2026-02-10',budgetId:'b'});
    const next=P.migrate(s);
    assert.equal(E.cardLedger(next,next.cards[0]).debt,E.cardLedger(s,s.cards[0]).debt);
    assert.deepEqual(P.migrate(next),next);assert.equal(E.spent(next,{id:'b'}),75);
    const paid=P.settle(next,'c','a',210,'2026-03-01');
    assert.equal(E.balance(paid),99790);assert.equal(E.cardLedger(paid,paid.cards[0]).debt,15);assert.equal(E.spent(paid,{id:'b'}),75);
    next.cards[0].paymentRestriction={active:true};assert.throws(()=>P.settle(next,'c','a',50,'2026-03-01'));
});
test('ruta inferida se sustituye una vez y conserva el consolidado',()=>{
    const s=book();E.addMovement(s,{id:'r',type:'transfer',accountId:'a',toAccountId:'b',amount:100,date:day,reconciliationOnly:true});
    const after=P.confirmRoute(s,'r',{accountId:'a',toAccountId:'b',date:day,reference:'Ficticia'});
    assert.equal(E.balance(s),E.balance(after));assert.equal(E.accountBalance(after,'b'),100);assert.equal(after.transactions[0].voided,true);
    assert.equal(F.accountTotals(after,'b','2026-01').income,0);
});
test('plan restante, máximos, ahorro desde inicio y consulta única sin doble reserva',()=>{
    const s=book();s.planning={savings:{startMonth:'2026-02',monthlyAmount:40},psychology:{visits:[
        {id:'consulta',date:'2026-01-08',amount:30,status:'confirmed',budgetId:'b'},{id:'quizas',date:'2026-01-09',amount:40,status:'optional'},
        {id:'cancelada',date:'2026-01-09',amount:60,status:'cancelled'}]}};
    s.budgets=[{id:'b',period:'2026-01',protected:true,remainingPlanAsOf:day,remainingIdeal:80,remainingMax:120,spentAtPlan:10,spent:10,oneOff:true}];
    const b=E.budgetView(s,day)[0];assert.equal(b.idealAmount,90);assert.equal(b.maxAmount,130);
    assert.equal(E.overview(s,day).raw,99920);
    assert.deepEqual(E.budgetView(s,'2026-02-01').map(b=>b.amount),[40]);
    assert.equal(E.obligations(s,'2026-01-31',{maximum:true}).length,2);
});
test('informe compartido y PDF excluyen hitos privados y montos indirectos',()=>{
    const s=book();s.goals=[{id:'g',name:'Objetivo reservado ficticio',amount:4000,paymentPlan:[{id:'h',private:true,name:'Hito confidencial'}]}];
    E.addMovement(s,{type:'expense',goalId:'g',milestoneId:'h',amount:2345,accountId:'a',date:day});
    assert.equal(P.milestoneProgress(s,s.goals[0]).toPay,1655);
    const sections=reportSections(s,{from:day,to:day},day);
    assert.doesNotMatch(JSON.stringify(sections),/confidencial|Objetivo reservado|2\.345|97\.655|Cuenta ficticia/);
    const pdf=createPDF(sections,'Resumen');assert.match(pdf,/^%PDF-1.4/);assert.match(pdf,/%%EOF$/);
});
test('cancelaciones, déficit y datos faltantes no generan un plazo ficticio',()=>{
    const s=book();s.settings.safetyBuffer=150000;
    s.incomes.scheduled=[{id:'cancelado',amount:150000,date:day,status:'cancelled'}];assert.ok(E.forecast(s,day,30).every(v=>v.cash<0));
    s.loans=[{id:'l',outstandingPrincipal:60000}];assert.ok(P.debtPlan(s,day,'avalanche',2000).warning);
    Object.assign(s.loans[0],{rateTan:0,monthlyPayment:5000});
    assert.equal(P.debtPlan(s,day,'snowball',5000).saved,6);
});

test('la reserva anterior y los consumos nuevos no duplican el respaldo de la tarjeta',()=>{
    const s=book();
    s.cards=[{id:'c',currentDebt:100,creditLimit:10000,closingDay:15,dueDay:5}];
    E.addMovement(s,{cardId:'c',cardAction:'purchase',type:'expense',date:day,amount:200});
    E.reserve(s,'c',300,'Reserva ficticia');
    assert.equal(E.overview(s,day).raw,99700);
    assert.equal(E.forecast(s,day,1)[0].minus,300);
    const next=P.settle(s,'c','a',150,day);
    assert.equal(E.forecast(next,day,1)[0].minus,150);
    assert.equal(E.overview(next,day).raw,99700);
});

test('las previsiones omiten cobros extraordinarios apagados y asignan aumentos por vínculo',()=>{
    const s=book();
    s.incomes.fixed=[{id:'sueldo',name:'IPS',payouts:[{id:'a',day:10,amount:100},{id:'b',day:20,amount:200}]}];
    s.incomes.salaryChanges=[{status:'confirmed',targetIncomeId:'sueldo',netDelta:50,date:'2026-01-01'},
        {status:'planned',targetIncomeId:'sueldo',payoutId:'b',netDelta:75,date:'2026-01-15'}];
    s.incomes.scheduled=[{id:'premio',date:'2026-01-25',amount:300,extraordinary:true}];
    assert.deepEqual(E.incomes(s,day,'2026-01-31').map(x=>x.amount),[150,200]);
    assert.deepEqual(E.incomes(s,day,'2026-01-31',{scenario:'optimistic'}).map(x=>x.amount),[150,275]);
});
