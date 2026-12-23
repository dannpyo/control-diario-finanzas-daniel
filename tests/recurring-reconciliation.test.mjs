import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import * as E from '../engine.mjs';
import {migrate} from '../planning.mjs';

const from='2026-01-01', through='2026-02-28';
const options={includeSettled:true,includePending:true};
const copy=()=>JSON.parse(readFileSync(new URL('../demo.json',import.meta.url),'utf8'));
function example(){
    const s=copy();
    s.incomes.fixed=[
        {id:'ips',name:'IPS',accountId:'demo',payouts:[{day:5,amount:100000},{day:25,amount:200000}]},
        {id:'anticipo-ips',name:'Anticipo IPS',payouts:[{day:6,amount:100000}]},
        ...[1,2,3].map(i=>({id:'v'+i,name:'MSPBS vínculo '+i,payouts:[{day:20,amount:50000}]})),
        {id:'other',name:'Fuente antigua sin identificar',payouts:[{day:3,amount:70000}]}
    ];
    s.incomes.scheduled=[
        {id:'advance-old',sourceId:'ips',name:'IPS/Anticipo IPS',date:'2026-01-05',amount:100000,status:'received'},
        {id:'balance-old',name:'IPS/Saldo IPS',date:'2026-01-24',amount:200000,invoicedAmount:210000,accountId:'demo'},
        {id:'guard-old',name:'Guardias/Guardias privadas',date:'2026-01-26',amount:80000,independent:true},
        {id:'bonus',name:'Aguinaldo IPS',date:'2026-01-31',amount:90000}
    ];
    s.incomes.variableRecurring={targetEstimate:50000,monthlyInvoices:{'2026-01':100000}};
    s.transactions=[
        {id:'bank-advance',type:'income',date:'2026-01-05',accountId:'demo',amount:100000,incomeId:'ips:2026-01:0'},
        {id:'bank-partial',type:'income',date:'2026-01-24',accountId:'demo',amount:60000,incomeId:'balance-old'},
        {id:'bank-guards',type:'income',date:'2026-01-26',accountId:'demo',amount:100000,incomeId:'guards:2026-01'}
    ];
    return s;
}

test('una copia del respaldo de demostración genera seis conceptos y conserva el libro original',()=>{
    const original=example(), snapshot=structuredClone(original);
    const migrated=migrate(original),reimported=migrate(JSON.parse(JSON.stringify(migrated)));
    assert.deepEqual(original,snapshot);
    assert.deepEqual(reimported,migrated);
    assert.deepEqual(reimported.transactions,original.transactions);
    assert.equal(E.balance(reimported),E.balance(original));
    assert.deepEqual(reimported.promotions,original.promotions);
    const rows=E.incomes(reimported,from,through,options);
    assert.equal(rows.length,13);
    for(const month of ['2026-01','2026-02']){
        assert.deepEqual(rows.filter(i=>i.occurrenceMonth===month).map(i=>i.id).sort(),
            Object.keys(E.recurringIncomeConcepts).map(concept=>E.recurringIncomeId(concept,month)).sort());
    }
    const advance=rows.find(i=>i.id==='income:ips-anticipo:2026-01');
    assert.deepEqual([advance.date,advance.collected,advance.remaining,advance.state],['2026-01-05',100000,0,'received']);
    assert.ok(advance.aliases.includes('advance-old'));
    const balance=rows.find(i=>i.id==='income:ips-saldo:2026-01');
    assert.deepEqual([balance.date,balance.accountId,balance.collected,balance.remaining,balance.state],
        ['2026-01-24','demo',60000,150000,'partial']);
    const guards=rows.find(i=>i.id==='income:guardias-privadas:2026-01');
    assert.deepEqual([guards.date,guards.amount,guards.remaining],['2026-01-26',100000,0]);
    assert.equal(rows.find(i=>i.id==='bonus').amount,90000);
    assert.equal(E.incomes(reimported,'2026-02-01',through).length,6);
});

test('el IPS sin concepto o desembolso queda por conciliar',()=>{
    const s=example();
    s.incomes.scheduled.push({id:'unnamed',name:'IPS',date:'2026-02-12',amount:100000});
    const rows=E.incomes(s,'2026-02-01',through,options);
    assert.equal(rows.find(i=>i.id==='unnamed').state,'review');
    assert.equal(E.incomes(s,'2026-02-01',through).filter(i=>i.conceptId?.startsWith('ips')).length,0);
    s.incomes.occurrenceAliases={unnamed:'ips:2026-02:1'};
    assert.equal(E.incomes(s,'2026-02-01',through).find(i=>i.id==='income:ips-saldo:2026-02').date,'2026-02-12');
});

test('un cobro de un periodo anterior conserva la fecha efectiva en el siguiente mes',()=>{
    const s=example();
    s.incomes.scheduled.push({id:'late-feb',name:'MSPBS vínculo 1',occurrenceMonth:'2026-01',date:'2026-02-02',amount:50000});
    assert.ok(E.incomes(s,'2026-02-01',through).some(i=>i.id==='income:mspbs-vinculo-1:2026-01'&&i.date==='2026-02-02'));
});

test('la coincidencia de movimientos es reversible y no cambia el saldo antes de confirmar',()=>{
    const s=example();
    const old=s.transactions[0];
    s.transactions.push({...old,id:'maybe-duplicate',incomeId:'advance-old'},
        {...old,id:'historical',historical:true});
    const before=E.balance(s);
    const [pair]=E.possibleDuplicateMovements(s);
    assert.equal(E.possibleDuplicateMovements(s).length,1);
    assert.equal(E.balance(s),before);
    const confirmed=E.reconcileDuplicateMovement(s,pair.id,'distinct');
    assert.deepEqual(confirmed.transactions,s.transactions);
    assert.equal(E.possibleDuplicateMovements(migrate(confirmed)).length,0);
    const corrected=E.reconcileDuplicateMovement(s,pair.id,'maybe-duplicate');
    assert.equal(E.balance(corrected),before-old.amount);
    assert.equal(corrected.transactions.length,s.transactions.length);
    assert.equal(corrected.transactions.find(t=>t.id==='maybe-duplicate').voided,true);
    assert.deepEqual(corrected.transactions.find(t=>t.id==='historical'),s.transactions.find(t=>t.id==='historical'));
    assert.equal(E.possibleDuplicateMovements(corrected).length,0);
});

test('liquidez excluye ingresos acreditados, cuotas pagadas y reservas repetidas de tarjeta',()=>{
    const s=example();
    s.budgets=[];
    s.obligations=[{id:'billed',name:'Cuota ficticia',dueDate:'2026-01-13',amount:5000,essential:true}];
    E.addMovement(s,{type:'expense',date:'2026-01-13',amount:5000,accountId:'demo',obligationId:'billed'});
    const card=s.cards[0];
    E.addMovement(s,{type:'expense',date:'2026-01-18',amount:40000,accountId:'demo',cardId:card.id,cardAction:'purchase'});
    const purchase=s.transactions.at(-1);
    s.reserves.push({id:'old-card-reserve',targetId:'card-cycle:'+card.id+':'+purchase.cardCycle,amount:40000});
    const remaining=E.forecast(s,'2026-01-27',40);
    assert.equal(remaining.flatMap(d=>d.events).filter(e=>e.kind==='reserve'&&e.name.includes('respaldo de consumos')).reduce((n,e)=>n+e.amount,0),40000);
    assert.equal(remaining.reduce((n,e)=>n+e.bankOut,0),40000);
    assert.equal(remaining.flatMap(d=>d.events.filter(e=>e.name==='Cuota ficticia'||e.name==='Anticipo IPS'&&d.date.startsWith('2026-01'))).length,0);
    const v=E.overview(s,'2026-01-27');
    assert.equal(v.raw,E.balance(s)-40000);
});

test('un mínimo informado y la liquidación de la misma deuda se protegen una vez',()=>{
    const s=copy();
    s.budgets=[];
    const c=s.cards[0];
    c.currentDebt=60000;
    c.nextDueDate='2026-01-26';
    c.statements=[{cycle:'2026-01',dueDate:'2026-01-26',minimumPayment:10000}];
    s.obligations=[
        {id:c.id,name:'Liquidación ficticia',essential:true,amount:60000,dueDate:c.nextDueDate},
        {id:'minimum',minimumOf:c.id,parentObligationId:c.id,name:'Mínimo ficticio',essential:true,amount:10000,dueDate:c.nextDueDate}
    ];
    E.reserve(s,c.id,60000,'Reserva de liquidación');
    const {raw,virtual,commitments}=E.overview(s,'2026-01-02');
    assert.equal(raw,E.balance(s)-60000);
    assert.equal(virtual,0);
    assert.equal(commitments,60000);
    assert.equal(E.forecast(s,'2026-01-02',30).reduce((n,d)=>n+d.bankOut,0),60000);
});

test('la factura sustituye la estimación duplicada y conserva el abono parcial',()=>{
    const s=example();
    s.incomes.scheduled.push({id:'balance-estimate',name:'Saldo IPS',date:'2026-01-24',amount:175000});
    const row=E.incomes(s,from,through,options).find(i=>i.id==='income:ips-saldo:2026-01');
    assert.deepEqual([row.amount,row.remaining,row.state],[210000,150000,'partial']);
    assert.ok(row.aliases.includes('balance-estimate'));
});

test('los ceros heredados de diciembre conservan el saldo previsto y no cambian enero',()=>{
    const s=copy();
    s.metadata.cutoffDate='2026-12-01';
    s.accounts.push({id:'target',name:'Banco ficticio',openingBalance:0});
    s.incomes.fixed=[
        {id:'ips',name:'IPS',payouts:[{day:5,amount:31000},{day:25,amount:47000}]},
        {id:'old-zero',name:'Saldo IPS',endMonth:'2026-12',payouts:[{day:25,amount:0}]}
    ];
    s.incomes.scheduled=[
        {id:'saldo-dic',name:'Saldo IPS',date:'2026-12-26',accountId:'target',amount:0,status:'expected'},
        {id:'saldo-ene',name:'Saldo IPS',date:'2027-01-24',accountId:'target',amount:65000,status:'expected'}
    ];
    const old=structuredClone(s);
    const corrected=migrate(s);
    const get=book=>E.incomes(book,'2026-12-01','2027-02-28',options).filter(i=>i.conceptId==='ips-saldo');
    assert.deepEqual(get(corrected).map(i=>[i.occurrenceMonth,i.remaining,i.date,i.accountId]),[
        ['2026-12',47000,'2026-12-26','target'],
        ['2027-01',65000,'2027-01-24','target'],
        ['2027-02',47000,'2027-02-25',undefined]
    ]);
    assert.deepEqual(migrate(corrected),corrected);
    assert.deepEqual(s,old);
    assert.deepEqual(corrected.transactions,s.transactions);
    assert.equal(E.balance(corrected),E.balance(s));
    corrected.incomes.scheduled[0].invoicedAmount=0;
    assert.equal(get(corrected)[0].remaining,0);
});

test('dos asientos del mismo anticipo con distinta fecha y referencia se concilian sin crear movimientos',()=>{
    const s=example(),original=s.transactions[0];
    s.transactions.push({...original,id:'duplicado',incomeId:'advance-old',date:'2026-01-06',reference:'Importación de prueba'});
    original.reference='Comprobante de prueba';
    const before=E.balance(s);
    const [pair]=E.possibleDuplicateMovements(s);
    assert.ok(pair);
    const next=E.reconcileDuplicateMovement(s,pair.id,'duplicado');
    assert.equal(E.balance(s),before);
    assert.equal(E.balance(next),before-original.amount);
    assert.equal(next.transactions.length,s.transactions.length);
    assert.deepEqual(next.transactions[0],original);
    const duplicate=next.transactions.find(t=>t.id==='duplicado');
    assert.equal(duplicate.duplicateOf,original.id);
    assert.equal(duplicate.voided,true);
    const anticipation=E.incomes(migrate(next),from,through,options).find(i=>i.id==='income:ips-anticipo:2026-01');
    assert.equal(anticipation.collected,original.amount);
    assert.equal(E.possibleDuplicateMovements(next).length,0);
});

test('conservar el asiento sin enlace conserva también la imputación del cobro confirmado',()=>{
    const s=example(),original=s.transactions[0];
    s.transactions.push({...original,id:'bank-unlinked',incomeId:null,description:'Ingreso importado'});
    const [pair]=E.possibleDuplicateMovements(s);
    const next=E.reconcileDuplicateMovement(s,pair.id,original.id);
    const i=E.incomes(next,from,through,options).find(i=>i.id==='income:ips-anticipo:2026-01');
    assert.deepEqual(i.receiptIds,['bank-unlinked']);
    assert.equal(i.collected,original.amount);
    assert.equal(E.possibleDuplicateMovements(next).length,0);
});

test('los aliases históricos convergen en la misma revisión aun con fechas y cuentas diferentes',()=>{
    const s=example();
    s.accounts.push({id:'other-bank',name:'Otra cuenta ficticia',openingBalance:0});
    const valid=s.transactions[0], amount=valid.amount;
    s.transactions.push({...valid,id:'duplicate-cross-account',incomeId:'advance-old',
        accountId:'other-bank',date:'2026-01-07',reference:'Importación ficticia'});
    const before=E.forecast(s,'2026-01-08',2)[0];
    const [pair]=E.possibleDuplicateMovements(s);
    assert.equal(pair.incomeId,'income:ips-anticipo:2026-01');
    assert.ok(E.projectionReviews(s,'2026-02-01','2026-02-28').some(i=>i.id==='transaction-duplicates'));
    assert.equal(E.accountBalance(s,'other-bank'),amount);
    assert.equal(E.incomes(s,from,through,options).find(i=>i.id===pair.incomeId).collected,2*amount);

    const next=E.reconcileDuplicateMovement(s,pair.id,'duplicate-cross-account');
    const after=E.forecast(next,'2026-01-08',2)[0], income=E.incomes(next,from,through,options).find(i=>i.id===pair.incomeId);
    assert.equal(after.bankBalance,before.bankBalance-amount);
    assert.equal(E.accountBalance(next,'other-bank'),0);
    assert.equal(income.collected,amount);
    assert.equal(income.remaining,0);
    assert.equal(E.possibleDuplicateMovements(next).length,0);
    assert.deepEqual(next.transactions[0],valid);
    assert.equal(next.transactions.at(-1).duplicateOf,valid.id);
    assert.equal(next.transactions.length,s.transactions.length);
});

test('dos abonos parciales iguales o un cobro superior aislado no se confunden con duplicados',()=>{
    const s=example();
    const first=s.transactions[0];
    first.amount=40000;
    s.incomes.scheduled.find(i=>i.id==='advance-old').status='expected';
    s.transactions.push({...first,id:'second-partial',incomeId:'advance-old',reference:'Comprobante distinto'});
    assert.equal(E.possibleDuplicateMovements(s).length,0);
    const lookup=()=>E.incomes(s,from,through,options).find(i=>i.id==='income:ips-anticipo:2026-01');
    assert.equal(lookup().state,'partial');
    assert.equal(lookup().remaining,20000);
    s.transactions.pop();
    first.amount=115000;
    assert.equal(lookup().state,'received');
    assert.equal(lookup().collected,115000);
    assert.equal(E.possibleDuplicateMovements(s).length,0);
});

test('una referencia repetida detecta dos abonos parciales y reabre lo pendiente al anular uno',()=>{
    const s=example(), first=s.transactions[0];
    first.amount=40000;
    first.reference='Comprobante repetido';
    s.incomes.scheduled.find(i=>i.id==='advance-old').status='expected';
    s.transactions.push({...first,id:'duplicate-partial',incomeId:'advance-old',date:'2026-01-08'});
    const [pair]=E.possibleDuplicateMovements(s);
    assert.ok(pair);
    const distinct=E.reconcileDuplicateMovement(s,pair.id,'distinct');
    assert.equal(E.balance(distinct),E.balance(s));
    assert.equal(E.possibleDuplicateMovements(distinct).length,0);
    const corrected=E.reconcileDuplicateMovement(s,pair.id,'duplicate-partial');
    assert.equal(E.incomes(corrected,from,through,options).find(i=>i.id===pair.incomeId).remaining,60000);
});
