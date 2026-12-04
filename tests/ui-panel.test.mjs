import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as E from '../engine.mjs';
import {accountsForPanel,accountTemplate,cardTemplate,debitProfile} from '../wallet.mjs';

test('Mis cuentas ordena bancos por defecto y deja efectivo y otras al final',()=>{
    const read = [
        {id:'otras',name:'Otras cuentas',displayOrder:0}, {id:'eko',bank:'Banco Familiar',alias:'Eko'},
        {id:'cash',name:'Efectivo de ejemplo',displayOrder:0}, {id:'continental',bank:'Continental'},
        {id:'come',bank:'Comecipar'}, {id:'itau',bank:'Itaú'}, {id:'bnf',name:'BNF de ejemplo'}
    ];
    assert.deepEqual(accountsForPanel(read).map(a=>a.id),['bnf','itau','come','continental','eko','cash','otras']);
    assert.equal(read[0].id,'otras');
    const withCustomOrder = read.map(a=>a.id==='eko'?{...a,displayOrder:2}:a);
    assert.deepEqual(accountsForPanel(withCustomOrder).map(a=>a.id),['eko','bnf','itau','come','continental','cash','otras']);
});

test('Eko asociado a Banco Familiar conserva su estilo sin cambiar el banco guardado',()=>{
    const account={id:'a',bank:'Banco Familiar',alias:'Eko ahorro',name:'Familiar ficticio'};
    assert.equal(accountTemplate(account),'eko');
    assert.equal(cardTemplate({bank:'Banco Familiar',brand:'Mastercard',name:'Eko débito'},'debit'),'eko-debit');
    assert.equal(accountTemplate({...account,template:'generic'}),'generic');
    assert.equal(account.bank,'Banco Familiar');
});

test('la demostración tiene débitos vinculados y mantiene separado su saldo',async()=>{
    const json=async name=>JSON.parse(await readFile(new URL('../'+name,import.meta.url),'utf8'));
    const [base,wallet]=await Promise.all([json('demo.json'),json('wallet-demo.json')]);
    const book=E.validate({...base,accounts:wallet.accounts,cards:wallet.cards});
    assert.equal(E.balance(book),1_000_000);
    assert.deepEqual(wallet.debitCards.map(profile=>debitProfile(null,profile,book.accounts).bank),['Itaú','Eko']);
    assert.equal(book.cards.some(c=>wallet.debitCards.some(d=>d.id===c.id)),false);
});
