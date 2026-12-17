import assert from 'node:assert/strict';
import test from 'node:test';
import * as E from '../engine.mjs';
import {spendingPosition} from '../daily-budget.mjs';
import {quoteGoalPurchase,simulateGoalPurchase} from '../goal-finance.mjs';
import {accountProjection} from '../planning.mjs';

function ledger(){
    const s=E.empty();
    s.metadata.cutoffDate='2026-01-01';
    s.accounts=[{id:'a',name:'Cuenta ficticia',openingBalance:100000},{id:'b',name:'Caja ficticia',openingBalance:50000}];
    return s;
}
const card={id:'credit',name:'Tarjeta ficticia',creditLimit:100000,currentDebt:0,
    closingDay:20,dueDay:5,settlementAccountId:'a'};

test('separa reservas y egresos, concilia los meses y distribuye por cuenta',()=>{
    const s=ledger();
    s.cards=[card];
    s.incomes.scheduled=[{id:'planned',name:'Cobro ficticio',date:'2026-01-24',amount:80000,accountId:'b'}];
    s.obligations=[{id:'due',name:'Cuota ficticia',amount:55000,dueDate:'2026-01-25',essential:true,accountId:'a'}];
    E.reserve(s,'due',55000,'Respaldo de cuota ficticia');
    E.reserve(s,'holding',5000,'Ahorro ficticio');
    E.addMovement(s,{type:'expense',date:'2026-01-12',cardId:'credit',cardAction:'purchase',accountId:'a',amount:35000});
    const start='2026-01-20',days=20,series=E.forecast(s,start,days);
    assert.equal(series[0].bankBalance,150000);
    assert.equal(series[0].cash,110000);
    assert.equal(series.find(p=>p.date==='2026-02-05').bankOut,35000);
    assert.equal(series.at(-1).bankBalance,140000);
    assert.equal(series.at(-1).cash,135000);
    assert.equal(series.at(-1).accounts.a,10000);
    assert.equal(series.at(-1).accounts.b,130000);
    const result=E.projectionSummary(series);
    assert.equal(result.months.length,2);
    assert.ok(result.months.every(m=>m.partial&&m.opening+m.income-m.outgoing===m.closing));
    assert.equal(accountProjection(s,start,E.addDays(start,days)).reduce((n,a)=>n+a.projected,0),140000);
});

test('conserva negativos y advierte por una obligación sin fecha',()=>{
    const s=ledger();
    s.obligations=[
        {id:'large',name:'Cuota ficticia',amount:200000,essential:true,dueDate:'2026-01-25',accountId:'a'},
        {id:'undated',name:'Compromiso sin fecha',amount:7000,essential:true}
    ];
    const result=E.projectionSummary(E.forecast(s,'2026-01-20',22));
    assert.equal(result.minimum.cash,-50000);
    assert.equal(result.minimum.date,'2026-01-25');
    assert.equal(result.maxDeficit,50000);
    assert.equal(result.firstDeficit.date,'2026-01-25');
    assert.deepEqual(result.deficitMonths,['2026-01','2026-02']);
    assert.ok(E.projectionReviews(s,'2026-01-20','2026-02-11').some(r=>r.id==='undated'));
});

test('los ciclos antes, durante y después del cierre respetan los extractos confirmados',()=>{
    const s=ledger();
    s.cards=[{...card,statements:[{cycle:'2026-01',dueDate:'2026-02-08'}]}];
    for(const [date,month,due] of [['2026-01-19','2026-01','2026-02-08'],['2026-01-20','2026-01','2026-02-08'],
        ['2026-01-21','2026-02','2026-03-05']]){
        E.addMovement(s,{type:'expense',cardAction:'purchase',cardId:'credit',accountId:'a',date,amount:10000});
        const t=s.transactions.at(-1);
        assert.equal(t.cardCycle,month);
        assert.equal(t.cardDueDate,due);
    }
    assert.deepEqual(E.projectionReviews(s,'2026-01-22','2026-03-30').map(r=>r.id),['card-cycle:credit:2026-02']);
    const corrected=E.correctPurchaseCycle(s,s.transactions[0].id,'2026-02','2026-01-22');
    assert.equal(corrected.transactions[0].cardCycle,'2026-02');
    assert.equal(corrected.transactions[0].cycleHistory[0].cycle,'2026-01');
    assert.equal(E.balance(corrected),E.balance(s));
    assert.equal(E.cardLedger(corrected,corrected.cards[0]).debt,30000);
    E.addMovement(corrected,{type:'expense',date:'2026-03-05',amount:10000,accountId:'a',obligationId:'card-cycle:credit:2026-02'});
    assert.throws(()=>E.correctPurchaseCycle(corrected,corrected.transactions[0].id,'2026-01','2026-03-05'),/vinculados/);
});

test('el simulador detalla mínimos y cuotas sin modificar el libro',()=>{
    const s=ledger();
    s.cards=[card];
    s.goals=[{id:'g',name:'Meta ficticia',amount:100000}];
    const params={goalId:'g',mode:'installments',cardId:'credit',accountId:'a',date:'2026-01-15',
        cashPrice:20000,total:24001,count:4};
    assert.throws(()=>quoteGoalPurchase(s,{...params,down:2000}),/Entrega y saldo en cuotas/);
    const snapshot=structuredClone(s);
    const result=simulateGoalPurchase(s,quoteGoalPurchase(s,params),params.date);
    assert.deepEqual(result.schedule.map(p=>p.amount),[6000,6000,6000,6001]);
    assert.equal(result.minimum.cash,125999);
    assert.equal(result.afterFirst.cash,125999);
    assert.equal(result.first90.cash,132000);
    assert.deepEqual(s,snapshot);
});

test('sin presupuesto activo el indicador no informa que está dentro del ideal',()=>{
    const s=ledger();
    const result=spendingPosition(s,'2026-01-15');
    assert.equal(result.today.status,'Sin presupuesto activo');
    assert.equal(result.week.max,null);
});

test('el pago mínimo previo reduce la liquidación del mismo saldo de apertura',()=>{
    const s=ledger();
    s.cards=[{...card,currentDebt:60000,nextDueDate:'2026-02-05',statements:[
        {cycle:'2026-01',dueDate:'2026-01-25',minimumPayment:10000,minimumStatus:'pending'}
    ]}];
    s.obligations=[
        {id:'credit',name:'Liquidación ficticia',amount:60000,dueDate:'2026-02-05',essential:false},
        {id:'minimum',name:'Mínimo ficticio',minimumOf:'credit',parentObligationId:'credit',amount:10000,
            dueDate:'2026-01-25',essential:true}
    ];
    const series=E.forecast(s,'2026-01-20',30);
    assert.equal(series.find(p=>p.date==='2026-01-25').bankOut,10000);
    assert.equal(series.find(p=>p.date==='2026-02-05').bankOut,50000);
    assert.equal(series.at(-1).bankBalance,90000);
});
