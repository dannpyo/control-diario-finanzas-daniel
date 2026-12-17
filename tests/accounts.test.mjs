import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.mjs';
import * as F from '../finance.mjs';
import {accountTemplate,accountTemplateChoice,accountTemplates} from '../wallet.mjs';

const date='2026-01-05';
function book() {
    const state=E.empty();
    state.metadata.cutoffDate=date;
    state.accounts=[
        {id:'a',name:'BNF ficticio',openingBalance:120_000,type:'savings'},
        {id:'b',name:'Otra cuenta ficticia',openingBalance:800_000,type:'bank'}
    ];
    return state;
}

test('las plantillas se pueden elegir y Comecipar usa el azul institucional',()=>{
    const cases=[
        [{name:'Banco Nacional de Fomento'},'bnf'],[{bank:'Itaú'},'itau'],[{name:'Comecipar'},'comecipar'],
        [{template:'comecipar'},'comecipar'],[{bank:'Continental'},'continental'],[{bank:'Eko'},'eko'],
        [{type:'cash'},'cash'],[{name:'Otra cuenta ficticia'},'generic'],[{bank:'BNF',template:'generic'},'generic']
    ];
    for(const [profile,expected] of cases) assert.equal(accountTemplate(profile),expected);
    assert.equal(accountTemplate({bank:'Otra entidad',name:'Ahorro BNF anterior'}),'generic');
    assert.equal(accountTemplateChoice('comecipar-green'),'comecipar');
    assert.equal(Object.hasOwn(accountTemplates,'comecipar-green'),false);
});

test('Inicio respeta orden, favoritas, visibilidad y el comportamiento de respaldos antiguos',()=>{
    const list=[
        {id:'legacy'}, {id:'shown',favorite:true,displayOrder:2}, {id:'hidden',favorite:true,showOnHome:false},
        {id:'archived',favorite:true,archived:true}, {id:'first',favorite:true,displayOrder:1}
    ];
    assert.deepEqual(F.homeAccounts(list).map(a=>a.id),['first','shown','legacy']);
    assert.deepEqual(F.homeAccounts([{id:'a'},{id:'b'},{id:'c'},{id:'d'}]).map(a=>a.id),['a','b','c','d']);
    assert.deepEqual(F.orderedAccounts(list).map(a=>a.id),['first','shown','legacy','hidden','archived']);
    assert.equal(list[0].id,'legacy');
});

test('los ingresos previstos vinculados mantienen el saldo hasta una confirmación y permiten otro destino',()=>{
    const s=book();
    s.incomes.scheduled=[{id:'planned',date:'2026-01-02',amount:75_000}];
    const assigned=F.assignIncomeDestination(s,'planned','a',date);
    const pending=()=>E.incomes(assigned,date,'2026-03-01',{includePending:true});
    assert.equal(E.balance(assigned),920_000);
    assert.equal(s.incomes.scheduled[0].accountId,undefined);
    assert.equal(pending()[0].accountId,'a');
    E.addMovement(assigned,{type:'income',incomeId:'planned',amount:25_000,accountId:'b',date});
    assert.equal(pending()[0].remaining,50_000);
    E.addMovement(assigned,{type:'income',incomeId:'planned',amount:50_000,accountId:'b',date});
    assert.equal(pending().length,0);
    assert.equal(E.accountBalance(assigned,'a'),120_000);
    assert.equal(E.accountBalance(assigned,'b'),875_000);
    assert.throws(()=>F.assignIncomeDestination(assigned,'planned','a',date),/pendiente/);
});

test('el destino de un ingreso recurrente se modifica por ocurrencia sin alterar las demás fechas',()=>{
    const s=book();
    s.incomes.fixed=[{id:'salary',name:'Ingreso ficticio',accountId:'a',payouts:[{day:18,amount:25_000}]}];
    const through='2026-02-20';
    const before=E.incomes(s,date,through);
    const changed=F.assignIncomeDestination(s,before[0].id,'b',date);
    assert.deepEqual(E.incomes(changed,date,through).map(i=>i.accountId),['b','a']);
    const cleared=F.assignIncomeDestination(changed,before[0].id,'',date);
    assert.deepEqual(E.incomes(cleared,date,through).map(i=>i.accountId),[null,'a']);
    assert.throws(()=>F.assignIncomeDestination(s,before[0].id,'invalid',date),/activa/);
    assert.equal(E.balance(changed),E.balance(s));
});

test('la conciliación, las transferencias y el estado de la cuenta cuadran con el saldo consolidado',()=>{
    const s=book();
    E.addMovement(s,{type:'transfer',accountId:'b',toAccountId:'a',amount:10_000,date});
    const next=F.reconcile(s,'a',134_000,date,'Ajuste ficticio');
    assert.equal(E.balance(next),924_000);
    assert.equal(E.balance(next),next.accounts.reduce((total,a)=>total+E.accountBalance(next,a.id),0));
    assert.deepEqual(F.accountPosition(next,next.accounts[0],date),{real:134_000,reconciled:true,updated:date});
    assert.equal(F.accountTotals(next,'a','2026-01').income,0);
    assert.equal(F.accountTotals(next,'b','2026-01').expense,0);
    assert.equal(F.accountTotals(next,'a','2026-01').received,10_000);
    assert.equal(F.accountTotals(next,'b','2026-01').sent,10_000);
});
