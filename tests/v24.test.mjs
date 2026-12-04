import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.mjs';
import * as F from '../finance.mjs';

const date = '2026-01-05';
const due = '2026-01-12';
const opening = () => {
    const book = E.empty();
    book.metadata.cutoffDate = date;
    book.accounts = [{id:'primary',name:'Cuenta ficticia',openingBalance:900_000},
        {id:'cash',name:'Efectivo ficticio',openingBalance:100_000}];
    return book;
};
const expense = (book,fields) => E.addMovement(book,{
    type:'expense',amount:50_000,date,accountId:'primary',...fields
});
const copy = x => structuredClone(x);

test('V2.3 se valida y exporta conservando IDs, campos desconocidos, anulados y pendientes', () => {
    const book=opening();
    book.pending=['Revisar un extracto ficticio'];
    book.accounts[1].extra={sample:'ficticio'};
    book.transactions=[{id:'hist',type:'expense',amount:1,historical:true},
        {id:'void',type:'expense',amount:1,date,accountId:'primary',voided:true}];
    book.obligations=[{id:'ob',amount:100_000,dueDate:due}];
    book.reserves=[{id:'r',targetId:'ob',amount:50_000}];
    const exported=JSON.parse(JSON.stringify(book));
    const loaded=E.importState(book,exported);
    assert.equal(loaded,book);
    assert.deepEqual(E.validate(loaded),exported);
    assert.equal(E.balance(loaded),1_000_000);
});

test('conciliación ajusta solo la diferencia a la fecha efectiva y deja auditable la apertura', () => {
    const book=opening();
    expense(book,{date:due,amount:50_000,id:'later'});
    const next=F.reconcile(book,'primary',920_000,date,'Saldo informado ficticio');
    assert.equal(E.accountBalance(next,'primary',date),920_000);
    assert.equal(E.accountBalance(next,'primary'),870_000);
    assert.equal(next.accounts[0].openingBalance,900_000);
    assert.equal(next.accounts[0].reconciliation.difference,20_000);
    assert.equal(next.accounts[0].reconciliation.movementId,next.transactions.at(-1).id);
    assert.equal(F.reconcile(next,'primary',920_000,date).transactions.length,2);
    assert.equal(F.accountTotals(next,'primary','2026-01').income,0);
    assert.equal(F.accountTotals(next,'primary','2026-01').adjustment,20_000);
    assert.equal(book.transactions.length,1);
});

test('transferencias quedan en ambas cuentas y no inflan ingresos ni gastos', () => {
    const book=opening();
    E.addMovement(book,{type:'transfer',accountId:'primary',toAccountId:'cash',amount:25_000,date});
    assert.equal(E.balance(book),1_000_000);
    assert.equal(E.accountBalance(book,'cash'),125_000);
    assert.equal(F.accountTotals(book,'cash','2026-01').received,25_000);
    assert.equal(F.accountTotals(book,'primary','2026-01').sent,25_000);
    assert.equal(F.accountTotals(book,'primary','2026-01').expense,0);
});

test('pago histórico parcial reduce el pendiente sin saldo, reserva duplicada ni gasto presupuestado', () => {
    const book=opening();
    book.recurringExpenses=[{id:'rent',name:'Alquiler ficticio',startMonth:'2026-01',day:4,amount:100_000}];
    const obligation=E.obligations(book,due)[0];
    const fields={date:'2026-01-04',amount:40_000,accountId:'primary',paymentMethod:'transfer',description:'Incluido en la apertura'};
    const partial=F.historicalPayment(book,obligation,fields);
    assert.equal(E.paid(partial,obligation.id),40_000);
    assert.equal(E.balance(partial),E.balance(book));
    assert.equal(E.obligations(partial,due)[0].remaining,60_000);
    assert.throws(()=>F.historicalPayment(partial,obligation,fields),/ya fue registrado/);
    assert.throws(()=>F.historicalPayment(partial,obligation,{...fields,amount:80_000}),/superior/);
    const full=F.historicalPayment(partial,obligation,{...fields,amount:60_000});
    assert.deepEqual(E.obligations(full,'2026-02-20').map(x=>x.id),['rent:2026-02']);
    assert.equal(F.accountTotals(full,'primary','2026-01').expense,0);
});

test('vincular y editar un gasto conserva un solo ID, saldo y trazabilidad', () => {
    const book=opening();
    book.obligations=[{id:'bill',name:'Factura ficticia',amount:50_000,dueDate:due}];
    expense(book,{id:'tx',description:'Factura ficticia',date:due});
    assert.equal(F.paymentCandidates(book,E.obligations(book,due)[0])[0].score,5);
    const linked=F.editMovement(book,'tx',{obligationId:'bill'});
    assert.equal(E.balance(linked),E.balance(book));
    assert.equal(E.paid(linked,'bill'),50_000);
    assert.equal(linked.transactions[0].id,'tx');
    const edited=F.editMovement(linked,'tx',{description:'Concepto corregido',amount:25_000});
    assert.equal(edited.transactions[0].edits.length,2);
    assert.equal(E.paid(edited,'bill'),25_000);
    assert.equal(E.balance(edited),975_000);
    assert.equal(book.transactions[0].edits,undefined);
});

test('corregir una transferencia no puede retirar fondos ya consumidos en destino', () => {
    const book=opening();
    E.addMovement(book,{type:'transfer',id:'t',accountId:'primary',toAccountId:'cash',amount:100_000,date});
    expense(book,{accountId:'cash',amount:180_000});
    assert.throws(()=>F.editMovement(book,'t',{amount:50_000}),/saldo insuficiente/);
    assert.equal(E.accountBalance(book,'cash'),20_000);
});

test('compras con tarjeta conservan datos conciliados al corregir texto', () => {
    const book=opening();
    book.cards=[{id:'tc',currentDebt:0,creditLimit:500_000,closingDay:10,dueDay:15}];
    expense(book,{id:'buy',cardAction:'purchase',cardId:'tc'});
    assert.throws(()=>F.editMovement(book,'buy',{amount:10_000}),/protegidos/);
    const edited=F.editMovement(book,'buy',{description:'Concepto cambiado'});
    assert.equal(E.cardLedger(edited,book.cards[0]).debt,50_000);
    assert.equal(edited.transactions[0].description,'Concepto cambiado');
    assert.equal(E.balance(edited),E.balance(book));
});

test('una obligación saldada completa automáticamente el objetivo vinculado', () => {
    const book=opening();
    const obligation={id:'purpose',amount:100_000,dueDate:due};
    book.obligations=[obligation];
    const goal={id:'g',amount:100_000,obligationId:'purpose'};
    book.goals=[goal];
    E.reserve(book,'purpose',100_000,'Objetivo ficticio');
    expense(book,{obligationId:'purpose',amount:100_000});
    assert.deepEqual(F.goalProgress(book,goal),{amount:100_000,saved:100_000,reserved:0,remaining:0,percent:100,status:'completed'});
});

test('cancelar suscripción deja cargo y deuda de crédito, quita renovaciones y provisión', () => {
    const book=opening();
    book.cards=[{id:'tc',currentDebt:0,creditLimit:500_000,closingDay:10,dueDay:15}];
    const sub={id:'sub',name:'Suscripción ficticia',amount:120_000,frequency:'annual',
        cardId:'tc',planRenewal:true,nextChargeDate:due,status:'active'};
    book.subscriptions=[sub];
    assert.deepEqual(F.subscriptionTotals(book),{annual:120_000,monthly:10_000});
    assert.ok(E.obligations(book,'2027-02-01').some(o=>o.subscriptionPeriod==='2027'));
    const charged=F.chargeSubscription(book,'sub',{date:due,period:'2026',amount:120_000,cardId:'tc'});
    assert.equal(F.nextSubscriptionRenewal(charged,sub),'2027-01-12');
    assert.throws(()=>F.chargeSubscription(charged,'sub',{date:due,period:'2026',amount:120_000,cardId:'tc'}),/Ya existe/);
    charged.subscriptions[0].status='cancelled';
    assert.equal(F.nextSubscriptionRenewal(charged,charged.subscriptions[0]),null);
    assert.equal(F.subscriptionTotals(charged).annual,0);
    assert.ok(E.obligations(charged,'2027-02-01').every(o=>o.subscriptionId!=='sub'));
    assert.equal(E.cardLedger(charged,book.cards[0]).debt,120_000);
    assert.equal(E.balance(charged),1_000_000);
});

test('un mínimo histórico no reaparece por consumos nuevos y la diferencia de crédito se conserva', () => {
    const book=opening();
    const card={id:'tc',currentDebt:0,creditLimit:500_000,reportedAvailable:380_000,closingDay:10,dueDay:15,minimumPayment:80_000};
    book.cards=[card];
    assert.equal(E.minimumStatus(book,card).amount,0);
    expense(book,{id:'buy',cardAction:'purchase',cardId:'tc'});
    assert.equal(E.cardLedger(book,card).available,450_000);
    assert.equal(card.reportedAvailable,380_000);
    assert.equal(E.minimumStatus(book,card).amount,null);
    assert.equal(E.minimumStatus(book,card,{minimumPayment:80_000}).reconcile,true);
    assert.equal(E.minimumStatus(book,card,{minimumPayment:80_000,minimumCoveredAtOpening:true}).amount,0);
});

test('lote salarial mantiene el neto y se anula de forma consistente', () => {
    const book=opening();
    book.obligations=[{id:'a',automatic:true,amount:50_000,dueDate:due}];
    const next=E.recordSalary(book,{date,amount:120_000,accountId:'primary'},[{obligationId:'a',amount:50_000}]);
    assert.equal(E.balance(next),1_120_000);
    assert.throws(()=>E.recordSalary(next,{date,amount:120_000,accountId:'primary'},[{obligationId:'a',amount:50_000}]),/ya registrado/);
    E.undo(next,next.transactions[1].id);
    assert.equal(E.balance(next),1_000_000);
    assert.equal(E.paid(next,'a'),0);
});

test('calendario separa fecha contractual, plan, débito e ingreso previstos', () => {
    const book=opening();
    book.obligations=[{id:'bill',name:'Factura ficticia',amount:40_000,essential:true,dueDate:due,
        suggestedDate:'2026-01-06',expectedDebitDate:'2026-01-13'}];
    book.incomes.scheduled=[{id:'pay',date:'2026-01-20',amount:20_000}];
    assert.deepEqual(F.scheduleEntries(book,date,'2026-01-22').map(x=>[x.type,x.date]),[
        ['Pago planificado','2026-01-06'],['Vencimiento',due],['Débito previsto','2026-01-13'],['Acreditación prevista','2026-01-20']
    ]);
    assert.equal(E.forecast(book,date,20).find(x=>x.date==='2026-01-06').minus,40_000);
    assert.equal(E.recommend(book,date).find(x=>x.id==='bill').recommended,0);
    const late=copy(book);
    late.obligations[0].suggestedDate='2026-01-22';
    assert.equal(E.forecast(late,date,20).find(x=>x.date===due).minus,40_000);
});

test('cronograma personalizado permite varias cuotas por mes y conserva condiciones de la deuda', () => {
    const book=opening();
    book.loans=[{id:'loan',name:'Préstamo ficticio',outstandingPrincipal:300_000,rateTan:9}];
    const fields={date:due,amount:50_000,principal:30_000,interest:17_000,tax:3_000};
    const two=F.addLoanInstallment(F.addLoanInstallment(book,'loan',fields),'loan',{...fields,date:'2026-01-28'});
    assert.equal(two.loans[0].paymentSchedule.length,2);
    assert.equal(two.loans[0].outstandingPrincipal,300_000);
    assert.equal(two.loans[0].rateTan,9);
    assert.equal(E.obligations(two,'2026-01-31').length,2);
    assert.throws(()=>F.addLoanInstallment(book,'loan',{...fields,tax:15_000}),/desglose/);
});

test('un pago parcial de renovación no elimina el resto pendiente ni se duplica como cargo', () => {
    const book=opening();
    const sub={id:'sub',name:'Suscripción ficticia',amount:100_000,nextChargeDate:due,status:'active',planRenewal:true};
    book.subscriptions=[sub];
    const [obligation]=E.obligations(book,due);
    expense(book,{obligationId:obligation.id,date:due});
    assert.equal(E.obligations(book,due)[0].remaining,50_000);
    assert.equal(F.nextSubscriptionRenewal(book,sub),due);
    assert.throws(()=>F.chargeSubscription(book,'sub',{date:due,amount:100_000,accountId:'primary'}),/Ya existe/);
    expense(book,{obligationId:obligation.id,date:due});
    assert.equal(E.obligations(book,due).length,0);
    assert.equal(F.nextSubscriptionRenewal(book,sub),'2026-02-12');
});

test('mover un vencimiento de una recurrencia no suprime el periodo siguiente', () => {
    const book=opening();
    book.recurringExpenses=[{id:'rent',name:'Alquiler ficticio',amount:40_000,startMonth:'2026-01',day:10}];
    const [january]=E.obligations(book,'2026-01-30');
    assert.equal(january.occurrenceMonth,'2026-01');
    book.obligations=[{...january,dueDate:'2026-02-05'}];
    assert.deepEqual(E.obligations(book,'2026-02-28').map(o=>[o.id,o.dueDate]),[
        ['rent:2026-01','2026-02-05'],['rent:2026-02','2026-02-10']
    ]);
});

test('un mínimo previo al corte no reaparece como obligación ni como sugerencia', () => {
    const book=opening();
    book.cards=[{id:'tc',currentDebt:250_000,creditLimit:500_000,minimumPayment:80_000}];
    book.obligations=[
        {id:'tc',amount:250_000},
        {id:'minimum',minimumOf:'tc',parentObligationId:'tc',amount:80_000,
            dueDate:'2026-01-03',essential:true}
    ];
    assert.equal(E.obligations(book,due).find(o=>o.id==='tc').remaining,250_000);
    assert.equal(E.obligations(book,due).some(o=>o.id==='minimum'),false);
});
