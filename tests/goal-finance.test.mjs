import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.mjs';
import {buildGoalPurchase,quoteGoalPurchase,simulateGoalPurchase} from '../goal-finance.mjs';
import {migrate,milestoneProgress,settle} from '../planning.mjs';
import {reportSections,createPDF} from '../reports.mjs';

const date='2026-01-08';
function book(){
    const s=E.empty();
    s.metadata.cutoffDate='2026-01-01';
    s.accounts=[{id:'a',openingBalance:300000,name:'Cuenta ficticia'}];
    s.cards=[{id:'c',name:'Tarjeta ficticia',currentDebt:0,closingDay:20,dueDay:5,commercialStatus:'active',
        graceConditionsVerified:true,creditLimit:500000,reportedAvailable:500000}];
    s.goals=[{id:'g',name:'Objetivo ficticio reservado',amount:150000,paymentPlan:[{id:'m',name:'Hito reservado',private:true,amount:150000}]}];
    return s;
}
const options={goalId:'g',milestoneId:'m',accountId:'a',cardId:'c',date,firstDue:'2026-02-05',
    mode:'installments',cashPrice:100000,total:110003,count:3};

test('una compra conserva el efectivo, el límite y la suma exacta de las cuotas',()=>{
    const s=book(),quote=quoteGoalPurchase(s,options);
    assert.deepEqual(quote.schedule.map(p=>p.amount),[36667,36667,36669]);
    const preview=simulateGoalPurchase(s,quote,date);
    assert.equal(E.balance(s),300000);
    assert.equal(s.transactions.length,0);
    assert.equal(preview.minimum.cash,189997);
    assert.equal(preview.creditAfter,389997);
    const next=buildGoalPurchase(s,quote);
    assert.equal(next.transactions.length,1);
    assert.equal(E.balance(next),300000);
    assert.equal(E.cardLedger(next,next.cards[0]).debt,110003);
    assert.equal(E.forecast(next,date,120).reduce((n,x)=>n+x.minus,0),110003);
    assert.deepEqual(E.obligations(next,'2026-05-01').map(o=>[o.dueDate,o.remaining]),
        [['2026-02-05',36667],['2026-03-05',36667],['2026-04-05',36669]]);
    assert.equal(milestoneProgress(next,next.goals[0]).paid,100000);
    const paid=settle(next,'c','a',36667,'2026-02-05');
    assert.equal(E.cardLedger(paid,paid.cards[0]).available,426664);
    assert.equal(E.balance(paid),263333);
    assert.equal(milestoneProgress(paid,paid.goals[0]).installmentPaid,36667);
    assert.equal(milestoneProgress(paid,paid.goals[0]).paid,100000);
});

test('pago mixto y liberación proporcional de capital sin consumir reservas ajenas',()=>{
    const s=book();
    E.reserve(s,'m',20000,'Hito ficticio');
    E.reserve(s,'otra',19000,'Reserva ficticia independiente');
    const quote=quoteGoalPurchase(s,{...options,mode:'mixed',down:20000,principal:80000,limitBasis:'principal'});
    const next=buildGoalPurchase(s,quote);
    assert.equal(E.balance(next),280000);
    assert.equal(E.reserved(next,'m'),0);
    assert.equal(E.reserved(next,'otra'),19000);
    assert.equal(E.cardLedger(next,next.cards[0]).available,420000);
    assert.equal(E.cardLedger(next,next.cards[0]).debt,90003);
    const part=settle(next,'c','a',15000,'2026-02-05');
    const ledger=E.cardLedger(part,part.cards[0]);
    assert.equal(ledger.debt,75003);
    assert.ok(ledger.available>420000&&ledger.available<435000);
    const done=settle(part,'c','a',75003,'2026-03-05');
    assert.equal(E.cardLedger(done,done.cards[0]).available,500000);
    assert.equal(E.balance(done),189997);
    assert.equal(E.reserved(done,'otra'),19000);
});

test('una reserva del mismo objetivo protege las cuotas sin duplicarlas en el flujo',()=>{
    const s=book();
    E.reserve(s,'g',120000,'Objetivo ficticio');
    const next=buildGoalPurchase(s,quoteGoalPurchase(s,options));
    assert.equal(E.reserved(next,'g'),120000);
    assert.equal(E.forecast(next,date,120).at(-1).cash,180000);
    const part=settle(next,'c','a',36667,'2026-02-05');
    assert.equal(E.reserved(part,'g'),83333);
    assert.equal(E.forecast(part,'2026-02-05',90).at(-1).cash,180000);
});

test('migración del corte resta consumo posterior, guarda ideal y máximo e ignora el plan al mes siguiente',()=>{
    const s=book();
    s.metadata.cutoffDate='2026-12-10';
    s.budgets=[{id:'food',period:'2026-12',name:'Alimentación',amount:10000,monthlyAmount:10000,spent:4000,protected:true}];
    E.addMovement(s,{type:'expense',amount:1000,accountId:'a',budgetId:'food',date:'2026-12-10'});
    s.planning={decemberRemaining:{period:'2026-12',asOf:'2026-12-10',categories:{food:{remainingIdeal:6000,remainingMax:9000}}},
        savings:{startDate:'2027-02-02',amount:50},psychology:{appointments:[{date:'2026-12-18',amount:80,status:'confirmed'}]},
        cardPaymentPlans:{c:{plannedDate:'2027-01-05'}},futureField:{anything:true}};
    const next=migrate(s),b=E.budgetView(next,'2026-12-10')[0];
    assert.equal(b.idealAmount,10000);
    assert.equal(b.maxAmount,13000);
    assert.equal(E.budgetLeft(next,b),5000);
    assert.equal(E.budgetView(next,'2027-01-01')[0].amount,10000);
    assert.equal(next.planning.savings.startMonth,'2027-02');
    assert.equal(next.cards[0].plannedSettlementDate,'2027-01-05');
    assert.deepEqual(next.transactions,s.transactions);
    assert.equal(E.balance(next),E.balance(s));
    assert.deepEqual(migrate(next),next);
});

test('el préstamo anticipado se limita al dinero propio disponible tras objetivos y reservas',()=>{
    const s=book();
    s.goals[0].paymentPlan[0].date='2026-02-15';
    E.reserve(s,'otra',100000,'Protegido');
    s.incomes.scheduled=[{id:'esperado',date:'2026-02-01',amount:400000}];
    const v=E.prepaymentPosition(s,date);
    assert.equal(v.credit,500000);
    assert.equal(v.futureIncome,400000);
    assert.equal(v.usable,50000);
});

test('el respaldo JSON conserva términos, cuotas y privacidad en informes compartidos',()=>{
    const s=book();
    const purchased=buildGoalPurchase(s,quoteGoalPurchase(s,{...options,mode:'mixed',down:25000}));
    const paid=settle(purchased,'c','a',30001,'2026-02-05');
    const restored=migrate(JSON.parse(JSON.stringify(paid)));
    assert.deepEqual(restored,paid);
    const report=reportSections(restored,{from:'2026-01-01',to:'2026-03-01',kind:'executive'},'2026-03-01');
    assert.doesNotMatch(JSON.stringify(report),/Objetivo ficticio|Hito reservado|25\.000|85\.003|244\.999|110\.003/);
    assert.match(createPDF(report,'Informe ejecutivo'),/^%PDF/);
});

test('permite comparar contado, tarjeta y cuotas, y advierte al exceder el límite',()=>{
    const s=book();
    s.cards[0].creditLimit=80000;
    const card=quoteGoalPurchase(s,{...options,mode:'single'});
    assert.ok(card.warnings.some(w=>w.includes('excede')));
    assert.throws(()=>buildGoalPurchase(s,card),/crédito/);
    const cash=quoteGoalPurchase(s,{...options,mode:'transfer'});
    assert.equal(buildGoalPurchase(s,cash).transactions[0].paymentMethod,'transfer');
    for(const count of [3,6,9,12,24]){
        const quote=quoteGoalPurchase(s,{...options,count});
        assert.equal(quote.schedule.reduce((n,p)=>n+p.amount,0),options.total);
    }
});
