import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.mjs';
import * as P from '../promotions.mjs';

const date = '2026-12-04';
const account = {id:'cash', openingBalance:1_000_000};

function fixture() {
    const state = E.empty();
    state.metadata.cutoffDate = date;
    state.accounts = [account];
    return state;
}
const expense = (state, fields) => E.addMovement(state, {
    type:'expense', accountId:account.id, date, amount:100_000, ...fields
});

test('un ID de movimiento repetido se rechaza antes de tocar el saldo', () => {
    const state = fixture();
    expense(state, {id:'reintento'});
    assert.throws(() => expense(state, {id:'reintento'}), /ya existe/);
    assert.equal(E.balance(state), 900_000);
});

test('anular un pago anterior a la reserva no aumenta el importe reservado', () => {
    const state = fixture();
    state.obligations.push({id:'ob', amount:500_000, dueDate:date, status:'pending', essential:true});
    expense(state, {id:'primer-pago', obligationId:'ob'});
    E.reserve(state,'ob',150_000,'Reserva ficticia');
    expense(state, {id:'segundo-pago', obligationId:'ob'});
    assert.equal(E.reserved(state,'ob'), 50_000);
    E.undo(state,'segundo-pago');
    assert.equal(E.reserved(state,'ob'), 150_000);
    E.undo(state,'primer-pago');
    assert.equal(E.reserved(state,'ob'), 150_000);
});

test('un débito automático repetido se rechaza y el sueldo conserva el neto', () => {
    const state = fixture();
    state.obligations.push({id:'auto',amount:150_000,automatic:true,dueDate:date});
    const income = {date, accountId:account.id, amount:350_000};
    const debit = {obligationId:'auto',amount:100_000};
    assert.throws(() => E.recordSalary(state,income,[debit,debit]), /ya registrado/);
    assert.throws(() => E.recordSalary(state,income,[{...debit,amount:200_000}]), /superior/);
    assert.equal(state.transactions.length,0);
    const result = E.recordSalary(state,income,[debit]);
    assert.equal(E.balance(result),1_350_000);
    assert.throws(() => E.recordSalary(result,income,[debit]), /ya registrado/);
});

test('recurrencias pagadas o canceladas y cuotas refinanciadas no reaparecen', () => {
    const state = fixture();
    state.recurringExpenses.push({id:'rent',startMonth:'2026-12',amount:200_000,day:10});
    state.loans.push({id:'old-loan',status:'refinanced'});
    state.obligations.push(
        {id:'custom-dec',sourceId:'rent',dueDate:'2026-12-10',amount:200_000,status:'paid'},
        {id:'rent:2027-01',sourceId:'rent',dueDate:'2027-01-10',amount:200_000,status:'cancelled'},
        {id:'old-loan:2027-01',sourceId:'old-loan',dueDate:'2027-01-10',amount:300_000,status:'pending'}
    );
    assert.deepEqual(E.obligations(state,'2027-02-20').map(o=>o.id), ['rent:2027-02']);
});

test('respaldo inválido falla antes de reemplazar el libro y V2 conserva campos adicionales', () => {
    const state = fixture();
    state.metadata.cutoffDate = '2026-02-31';
    assert.throws(() => E.validate(state), /corte válida/);
    state.metadata.cutoffDate = date;
    state.transactions.push({id:'tx',type:'transfer',accountId:account.id,toAccountId:'unknown',date,amount:1});
    assert.throws(() => E.validate(state), /destino/);
    state.transactions.pop();
    state.reserves.push({id:'1',targetId:'goal',amount:100},{id:'2',targetId:'goal',amount:100});
    assert.throws(() => E.validate(state), /duplicada/);
    state.reserves.pop();
    state.extra = {note:'ficticia'};
    assert.deepEqual(E.importState(fixture(),state).extra,state.extra);
});

test('ciclo sin extracto o sin conciliación no sugiere pagar; la reserva continúa', () => {
    const state = fixture();
    const card = {id:'card',closingDay:10,dueDay:5,currentDebt:0,creditLimit:1_000_000};
    state.cards.push(card);
    expense(state,{cardId:card.id,cardAction:'purchase'});
    const recommendation = () => E.recommend(state,date).find(o => o.kind==='card_cycle');
    assert.equal(E.overview(state,date).cardDebt,100_000);
    assert.equal(recommendation().recommended,0);
    card.statements = [{cycle:'2026-12',dueDate:'2027-01-05',requiredPayment:130_000,confirmedAt:date,existingPaymentIds:[]}];
    assert.equal(recommendation().recommended,0);
    card.statements[0].requiredPayment = 100_000;
    assert.equal(recommendation().recommended,100_000);
    expense(state,{id:'payment',amount:50_000,obligationId:recommendation().id});
    assert.equal(recommendation().recommended,50_000);
});

test('flujo conservador excluye cobros previstos y retiene el excedente reservado', () => {
    const state = fixture();
    state.incomes.scheduled.push({id:'income',date:'2026-12-06',amount:300_000});
    state.obligations.push({id:'essential',essential:true,amount:100_000,dueDate:'2026-12-05'});
    E.reserve(state,'essential',150_000,'Reserva ficticia');
    const expected = E.forecast(state,date,2);
    const conservative = E.forecast(state,date,2,{includeExpected:false});
    assert.equal(expected.at(-1).cash,1_150_000);
    assert.equal(conservative.at(-1).cash,850_000);
    assert.equal(E.balance(state),1_000_000);
});

test('tope de compra agotado no habilita descuentos fijos y sucursales se filtran por comercio', () => {
    const state = fixture();
    const card = {id:'d',method:'debit',accountId:account.id,bank:'Ficticio'};
    const promo = {id:'p',bank:'Ficticio',merchant:'Red ficticia',merchants:['Comercio A','Comercio B'],
        branchDirectory:{'Comercio A':['Centro ficticio'],'Comercio B':['Norte ficticio']},
        type:'discount',fixedAmount:500,monthlyPurchaseCap:0,capScope:'account'};
    assert.equal(P.quote(state,promo,card,{date,amount:1000,merchant:'Comercio A',branch:'Centro ficticio'}).charge,1000);
    assert.equal(P.branchMatches(promo,'centro','Comercio A'),true);
    assert.equal(P.branchMatches(promo,'centro','Comercio B'),false);
});

test('indicadores de promociones aceptan nombres que coinciden con claves de objetos', () => {
    const state = fixture();
    expense(state,{promoAction:'purchase',promotionId:'fic',promotionBank:'__proto__',discountAmount:1000});
    assert.equal(P.metrics(state,'2026-12').byBank['__proto__'].discounts,1000);
    assert.equal(Object.prototype.discounts,undefined);
});

test('respaldo de catálogo privado valida las cuentas y no entra al catálogo documental', () => {
    const catalog = P.empty();
    catalog.debitCards.push({id:'debit',name:'Débito ficticio',bank:'Ficticio',accountId:account.id});
    const raw = {schemaVersion:P.PRIVATE_CATALOG_SCHEMA,catalog};
    assert.deepEqual(P.restorePrivateCatalog(raw,[account]),catalog);
    assert.throws(() => P.restorePrivateCatalog(raw,[]), /sin cuenta asociada/);
    assert.throws(() => P.validate(raw), /promociones_v1/);
    assert.equal('debitCards' in P.exportCatalog(catalog),false);
});
