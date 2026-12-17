import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.mjs';
import {spendingPosition} from '../daily-budget.mjs';
import {migrate,settle} from '../planning.mjs';
import {editMovement} from '../finance.mjs';

const date='2026-12-07';
function setup(){
    const s=E.empty();
    s.metadata.cutoffDate='2026-12-01';
    s.accounts=[{id:'a',name:'Cuenta ficticia',openingBalance:300000}];
    s.incomes.scheduled=[{id:'salary',name:'Sueldo ficticio',date:'2026-12-14',amount:100000,accountId:'a'}];
    return s;
}
const budget=(id,name,ideal,max=ideal)=>({id,name,period:'2026-12',amount:ideal,idealAmount:ideal,maxAmount:max,protected:true});
function post(s,id,budgetId,amount,fields={}){
    E.addMovement(s,{id,type:'expense',accountId:'a',date,budgetId,amount,...fields});
}

test('clasificación conservadora excluye programas y partidas especiales, con excepción explícita',()=>{
    const s=setup();
    s.budgets=[budget('food','Alimentación',35000),budget('xmas','Navidad',80000),
        budget('visit','Consulta puntual',10000),budget('fix','Limpieza programada',3500),budget('unlabeled','Otra partida',6000)];
    post(s,'x','xmas',3000);
    const x=spendingPosition(s,date);
    assert.deepEqual(x.rules.map(r=>r.id),['food']);
    assert.equal(x.today.spent,0);
    assert.equal(x.today.amount,5000);
    assert.equal(E.budgetLeft(s,s.budgets[1]),77000);
    s.budgets[3].spendingClass='daily';
    assert.deepEqual(spendingPosition(s,date).rules.map(r=>r.id),['food','fix']);
});

test('el ideal y el máximo conjunto limitan Inicio y la proyección',()=>{
    const s=setup();
    s.budgets=[budget('food','Alimentación',35000,70000),budget('leisure','Ocio',21000,42000)];
    s.planning={dailyBudgets:{'2026-12':{ideal:14000,max:28000,remaining:false,endMode:'income'}}};
    const before=spendingPosition(s,date);
    assert.equal(before.today.ideal,2000);
    assert.equal(before.today.max,4000);
    assert.equal(before.week.amount,28000);
    assert.equal(E.overview(s,date).budgetReserve,14000);
    assert.equal(E.forecast(s,date,7,{scenario:'maximum'})[0].minus,28000);
    post(s,'buy','food',3000);
    assert.equal(spendingPosition(s,date).week.amount,24997);
    const edited=editMovement(s,'buy',{amount:3500});
    assert.equal(spendingPosition(edited,date).today.spent,3500);
    assert.equal(spendingPosition(edited,date).today.amount,3500);
});

test('migración idempotente del agregado y sus componentes, con consumo de la misma fecha',()=>{
    const s=setup();
    s.budgets=[{...budget('daily','Cotidiano',50000,65000),components:['Alimentación','Farmacia']},
        budget('legacy-remaining:2026-12:Alimentación','Alimentación',30000,40000),
        budget('legacy-remaining:2026-12:Farmacia','Farmacia',20000,25000),budget('trip','Vacaciones',33000)];
    s.planning={asOf:'2026-12-07T12:00:00-03:00',decemberRemaining:{dailyIdeal:30000,dailyMax:45000,
        holidayIdeal:18000,holidayMax:20000,categories:{
            'Alimentación':{ideal:15000,max:20000},'Farmacia':{ideal:8000,max:11000}}}};
    post(s,'prior','legacy-remaining:2026-12:Alimentación',8000,{date:'2026-12-06'});
    post(s,'same-before','daily',3000,{createdAt:'2026-12-07T11:00:00-03:00'});
    post(s,'same-after','legacy-remaining:2026-12:Farmacia',5000,{createdAt:'2026-12-07T13:00:00-03:00'});
    E.reserve(s,'vacaciones-ficticias',12000,'Fondo ficticio');
    const upgraded=migrate(s),x=spendingPosition(upgraded,date);
    assert.equal(upgraded.planning.dailyBudgets['2026-12'].asOf,date);
    assert.equal(upgraded.planning.dailyBudgets['2026-12'].spentAtPlan,11000);
    assert.deepEqual(upgraded.planning.dailyBudgets['2026-12'].includedMovementIds,['prior','same-before']);
    assert.deepEqual(upgraded.transactions,s.transactions);
    assert.equal(E.balance(upgraded),E.balance(s));
    assert.deepEqual(upgraded.reserves,s.reserves);
    assert.ok(upgraded.budgets.filter(b=>b.id.includes('legacy-remaining')&&!b.id.endsWith('holiday')).every(b=>b.archived&&b.componentOf==='daily'));
    assert.deepEqual(x.rules.map(r=>r.id),['daily']);
    assert.equal(x.budgetIdeal,25000);
    assert.equal(x.budgetMax,40000);
    assert.equal(x.week.amount,39998);
    assert.deepEqual(migrate(upgraded),upgraded);
    post(upgraded,'same-new','daily',2000);
    assert.equal(spendingPosition(upgraded,date).budgetIdeal,23000);
    assert.equal(upgraded.planning.dailyBudgets['2026-12'].spentAtPlan,11000);
    assert.equal(E.budgetView(upgraded,'2027-01-10').some(b=>b.name==='Fiestas'),false);
    assert.equal(spendingPosition(upgraded,'2027-01-10').joint,null);
});

test('el saldo gastado en la fecha de un plan no se incorpora sin evidencia',()=>{
    const s=setup();
    s.budgets=[{...budget('food','Alimentación',30000),remainingPlanAsOf:date,remainingIdeal:20000,remainingMax:25000}];
    post(s,'same-day','food',4000);
    const next=migrate(s);
    assert.equal(next.budgets[0].spentAtPlan,0);
    assert.equal(next.budgets[0].baselineReview,true);
    post(next,'new','food',1000);
    assert.equal(spendingPosition(next,date).budgetIdeal,15000);
    assert.deepEqual(migrate(next),next);
});

test('una categoría mensual excedida genera una alerta sin pintar la semana en déficit',()=>{
    const s=setup();
    s.budgets=[budget('food','Alimentación',5000),budget('other','Ocio',70000)];
    post(s,'too-much','food',10000,{date:'2026-12-02'});
    const x=spendingPosition(s,date);
    assert.equal(x.excesses[0].name,'Alimentación');
    assert.equal(x.excesses[0].max,5000);
    assert.ok(x.week.amount>0);
    assert.notEqual(x.week.tone,'bad');
});

test('se difiere solo el saldo posterior al cobro previsto y se liquida una vez',()=>{
    const s=setup();
    s.budgets=[budget('food','Alimentación',35000)];
    s.cards=[{id:'early',name:'Temprana',currentDebt:0,creditLimit:100000,closingDay:5,dueDay:10,fundingIncomeId:'salary'},
        {id:'late',name:'Posterior',currentDebt:0,creditLimit:150000,closingDay:20,dueDay:26,fundingIncomeId:'salary'}];
    post(s,'early-p','food',20000,{cardId:'early',cardAction:'purchase',date:'2026-12-02'});
    post(s,'late-p','food',15000,{cardId:'late',cardAction:'purchase'});
    const before=E.overview(s,date);
    const plans=E.cardFundingPlans(s,date);
    assert.equal(plans.find(p=>p.cardId==='early').allocated,0);
    assert.equal(plans.find(p=>p.cardId==='late').allocated,15000);
    assert.equal(before.commitments,20000);
    assert.equal(before.balance,300000);
    const flow=E.forecast(s,date,25);
    assert.equal(flow[0].minus,20000);
    assert.equal(flow[7].plus,100000);
    assert.equal(flow[7].minus,15000);
    assert.equal(E.forecast(s,date,25,{includeExpected:false})[0].minus,35000);
    const paid=settle(s,'late','a',15000,date);
    assert.equal(E.cardFundingPlans(paid,date).some(p=>p.cardId==='late'),false);
    assert.equal(spendingPosition(paid,date).budgetIdeal,spendingPosition(s,date).budgetIdeal);
});

test('dos deudas no pueden usar dos veces el mismo cobro previsto',()=>{
    const s=setup();
    s.incomes.scheduled[0].amount=20000;
    s.obligations=[{id:'later',name:'Cuota ficticia',amount:14000,dueDate:'2026-12-22',fundingIncomeId:'salary'},
        {id:'first',name:'Cuota más cercana',amount:12000,dueDate:'2026-12-19',fundingIncomeId:'salary'}];
    assert.deepEqual(E.cardFundingPlans(s,date).map(p=>[p.id,p.allocated]),[['first',12000],['later',8000]]);
    const flow=E.forecast(s,date,20);
    assert.equal(flow[7].plus,20000);
    assert.equal(flow[7].minus,20000);
    assert.equal(flow[15].minus,6000);
    assert.equal(E.forecast(s,date,20,{includeExpected:false})[12].minus,12000);
});

test('retira partidas ficticias creadas por leer límites escalares como categorías',()=>{
    const s=setup();
    s.budgets=[budget('legacy-remaining:2026-12:dailyIdeal','dailyIdeal',10000),
        budget('legacy-remaining:2026-12:dailyMax','dailyMax',20000),
        budget('legacy-remaining:2026-12:holidayIdeal','holidayIdeal',12000)];
    s.planning={asOf:date,decemberRemaining:{dailyIdeal:10000,dailyMax:20000,holidayIdeal:12000,holidayMax:15000}};
    const next=migrate(s);
    assert.equal(E.budgetView(next,date).length,2);
    assert.equal(spendingPosition(next,date).week.amount,19999);
    assert.equal(next.budgets.filter(b=>b.archived).length,3);
    assert.deepEqual(migrate(next),next);
});
