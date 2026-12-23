import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.mjs';
import {migrate} from '../planning.mjs';

const date='2026-01-02',end='2026-01-31';
function book(){
    const s=E.empty();
    s.metadata.cutoffDate='2026-01-01';
    s.accounts=[{id:'a',name:'Cuenta ficticia',openingBalance:300000}];
    s.incomes.fixed=[{id:'salary',name:'Sueldo ficticio',institution:'Institución ficticia',accountId:'a',
        payouts:[{id:'advance',conceptId:'ips-anticipo',day:5,amount:100000},{id:'main',conceptId:'ips-saldo',day:22,amount:200000}]}];
    return s;
}
const options={includePending:true,includeSettled:true};
test('anticipo y saldo conservan identidad por desembolso, con cobro parcial y alias',()=>{
    const s=book();
    s.incomes.scheduled=[
        {id:'legacy-advance',name:'Anticipo ficticio',date:'2026-01-05',sourceId:'salary',payoutId:'advance',amount:100000,status:'received'},
        {id:'legacy-main',name:'Saldo ficticio',date:'2026-01-22',sourceId:'salary',payoutId:'main',amount:190000}
    ];
    for(const [incomeId,amount] of [['salary:2026-01:0',100000],['legacy-main',40000]])
        E.addMovement(s,{incomeId,date:'2026-01-05',accountId:'a',amount,type:'income'});
    const rows=E.incomes(s,date,end,options);
    assert.deepEqual(rows.map(i=>[i.id,i.remaining,i.state]),[['income:ips-anticipo:2026-01',0,'received'],['income:ips-saldo:2026-01',150000,'partial']]);
    assert.equal(rows[0].receiptIds.length,1);
    assert.deepEqual(migrate(migrate(s)),migrate(s));
    assert.equal(E.balance(migrate(s)),440000);
});

test('factura guardias una vez y permite comparar escenarios en meses sin factura',()=>{
    const s=book();
    s.incomes.variableRecurring={target:72000,floorEstimate:42000,customEstimate:81000,optimisticEstimate:105000,monthlyInvoices:{'2026-01':90000}};
    s.incomes.scheduled=[{id:'guards-legacy',name:'Guardias',sourceId:'guards',date:'2026-01-28',amount:72000}];
    const guards=(scenario)=>E.incomes(s,date,'2026-02-28',{scenario}).filter(i=>i.sourceId==='guards').map(i=>i.amount);
    assert.deepEqual(guards('base'),[90000,72000]);
    assert.deepEqual(guards('conservative'),[90000,42000]);
    assert.deepEqual(guards('custom'),[90000,81000]);
    assert.deepEqual(guards('optimistic'),[90000,105000]);
});

test('similitud pide revisión y los ingresos independientes iguales siguen separados',()=>{
    const s=book();
    s.incomes.scheduled=[
        {id:'amb',name:'Sueldo ficticio',date:'2026-01-22',amount:200000},
        ...['one','two'].map(id=>({id,name:'Ingreso ficticio independiente',date:'2026-01-22',amount:200000,independent:true})),
        {id:'cancelled',name:'Ingreso cancelado',date:'2026-01-22',amount:200000,status:'cancelled'}
    ];
    const rows=E.incomes(s,date,end,options);
    assert.equal(rows.find(i=>i.id==='amb').state,'review');
    assert.equal(rows.find(i=>i.id==='cancelled').remaining,0);
    const selected=E.incomes(s,date,end);
    assert.ok(['one','two'].every(id=>selected.some(i=>i.id===id)));
    assert.ok(!selected.some(i=>i.id==='amb'));
    assert.equal(E.projectionReviews(s,date,end)[0].id,'amb');
    assert.equal(s.transactions.length,0);
});

test('una retención de grupo se aplica una vez entre vínculos y una no asignada sigue visible',()=>{
    const s=book();
    s.obligations=[{id:'group',name:'Retención ficticia',automatic:true,amount:130000,collectionMode:'salary_withheld_at_credit',
        salaryIncomeInstitution:'Institución ficticia',dueDate:'2026-01-15'},
    {id:'unmatched',name:'Retención sin vínculo',automatic:true,amount:22000,collectionMode:'salary_withheld_at_credit',dueDate:'2026-01-15'}];
    const flow=E.forecast(s,date,29);
    assert.equal(flow.find(p=>p.date==='2026-01-05').minus,100000);
    assert.equal(flow.find(p=>p.date==='2026-01-22').minus,30000);
    assert.equal(flow.find(p=>p.date==='2026-01-15').minus,22000);
    assert.deepEqual(E.projectionReviews(s,date,end).map(x=>x.id),['unmatched']);
    const received=E.recordSalary(s,{date:'2026-01-22',incomeId:'salary:2026-01:payout:main',accountId:'a',amount:70000,amountMode:'net'},
        [{obligationId:'group',amount:130000}]);
    assert.equal(E.balance(received),370000);
    assert.equal(E.paid(received,'group'),130000);
});

test('aumentos no confirmados solo en optimista y en su desembolso',()=>{
    const s=book();
    s.incomes.salaryChanges=[{status:'confirmed',targetIncomeId:'salary',date:'2026-01-07',netDelta:11000,payoutId:'main'},
        {status:'planned',targetIncomeId:'salary',date:'2026-01-12',netDelta:30000,payoutId:'main'}];
    assert.deepEqual(E.incomes(s,date,end).map(i=>i.amount),[100000,211000]);
    assert.deepEqual(E.incomes(s,date,end,{scenario:'optimistic'}).map(i=>i.amount),[100000,230000]);
});

test('la anulación de un duplicado conserva la ocurrencia recurrente y sus referencias',()=>{
    const s=book();
    s.incomes.scheduled=[{id:'migration-duplicate',sourceId:'salary',payoutId:'advance',date:'2026-01-05',
        amount:100000,status:'cancelled',cancelledDuplicate:true}];
    const occurrence=E.incomes(s,date,end,options).find(i=>i.payoutId==='advance');
    assert.equal(occurrence.remaining,100000);
    assert.ok(occurrence.aliases.includes('migration-duplicate'));
    assert.equal(s.transactions.length,0);
});

test('la retención vinculada a un desembolso tiene prioridad y usa su fecha efectiva',()=>{
    const s=book();
    s.obligations=[
        {id:'group',name:'Retención de grupo ficticia',automatic:true,amount:80000,
            collectionMode:'salary_withheld_at_credit',salaryIncomeInstitution:'Institución ficticia',dueDate:'2026-01-03'},
        {id:'linked',name:'Retención vinculada ficticia',automatic:true,amount:70000,
            collectionMode:'salary_withheld_at_credit',salaryOccurrenceId:'salary:2026-01:0',dueDate:'2026-02-01'}
    ];
    const result=E.forecast(s,date,29);
    assert.equal(result.find(x=>x.date==='2026-01-05').bankOut,100000);
    assert.equal(result.find(x=>x.date==='2026-01-22').bankOut,50000);
    const next=E.recordSalary(s,{date:'2026-01-05',incomeId:'salary:2026-01:0',accountId:'a',amount:30000,amountMode:'net'},
        [{obligationId:'linked',amount:70000}]);
    assert.equal(E.balance(next),330000);
    assert.equal(E.paid(next,'linked'),70000);
});
