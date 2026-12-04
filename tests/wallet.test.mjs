import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.mjs';
import * as P from '../promotions.mjs';
import {accountTemplate,cardTemplate,cardTemplatesFor,cardText,lastDigits,safeCardArt,debitActivity,debitProfile,assertUnusedCard} from '../wallet.mjs';

test('la billetera infiere los seis diseños y permite cambiar la plantilla',()=>{
    const catalog=[
        ['BNF','Visa','Clásica','credit','bnf-visa'],
        ['Basa','Mastercard','Clásica','credit','basa-mastercard'],
        ['Continental','Mastercard','Clásica','credit','continental-classic'],
        ['Continental','Visa','Oro','credit','continental-gold'],
        ['Itaú','Mastercard','Débito','debit','itau-debit'],
        ['Eko','Mastercard','Débito','debit','eko-debit']
    ];
    for(const [bank,brand,productCategory,method,key] of catalog){
        assert.equal(cardTemplate({bank,brand,productCategory},method),key);
        assert.equal(cardTemplate({bank,brand,productCategory,template:'generic'},method),'generic');
    }
    assert.equal(cardTemplatesFor('debit').some(([key])=>key==='bnf-visa'),false);
    assert.equal(cardTemplatesFor('credit').some(([key])=>key==='itau-debit'),false);
});

test('la plantilla Comecipar solo decora cuentas y se puede desactivar',()=>{
    assert.equal(accountTemplate({name:'Comecipar Ahorro ficticio',type:'savings',color:'emerald'}),'comecipar');
    assert.equal(accountTemplate({name:'Comecipar Ahorro ficticio',template:'generic'}),'generic');
    assert.equal(accountTemplate({name:'Ahorro ficticio',type:'savings',template:'comecipar'}),'comecipar');
    assert.equal(accountTemplate({name:'Ahorro ficticio',type:'savings',template:'comecipar-green'}),'comecipar');
    assert.equal(accountTemplate({name:'Efectivo',template:'comecipar',type:'cash'}),'cash');
});

test('solo se muestran cuatro dígitos y una imagen raster local validada',()=>{
    assert.equal(lastDigits({last4:'0030'}),'0030');
    assert.equal(lastDigits({last4:'0000000000000000'}),'');
    assert.throws(()=>cardText('0000 0000 0000 0000'),/cuatro dígitos/);
    assert.equal(safeCardArt('https://imagen.example/tarjeta.jpg'),'');
    assert.equal(safeCardArt('data:image/svg+xml;base64,PHN2Zz4='),'');
    assert.equal(safeCardArt('data:image/jpeg;base64,AA=='),'data:image/jpeg;base64,AA==');
});

test('dos tarjetas conservan el mismo vínculo y el saldo pertenece solo a la cuenta',()=>{
    const book=E.empty(), date=book.metadata.cutoffDate;
    book.accounts=[{id:'bank',name:'Ahorro ficticio',openingBalance:100_000,type:'savings'},{id:'cash',type:'cash',openingBalance:12_000}];
    const profiles=['uno','dos'].map(id=>debitProfile(null,{id,name:id,bank:'Banco ficticio',accountId:'bank'},book.accounts));
    assert.deepEqual(profiles.map(c=>c.accountId),['bank','bank']);
    assert.throws(()=>debitProfile(profiles[0],{accountId:'cash'},book.accounts),/cuenta bancaria/);
    assert.throws(()=>debitProfile(profiles[0],{accountId:'ausente'},book.accounts),/cuenta bancaria/);
    E.addMovement(book,{id:'buy',type:'expense',debitCardId:'uno',accountId:profiles[0].accountId,date,amount:40_000});
    E.addMovement(book,{id:'buy2',type:'expense',debitCardId:'dos',accountId:profiles[1].accountId,date,amount:10_000});
    assert.equal(E.balance(book),62_000);
    assert.equal(E.accountBalance(book,'bank'),50_000);
    assert.equal(E.overview(book).cardDebt,0);
    assert.deepEqual(debitActivity(book.transactions,'uno').purchases.map(t=>t.id),['buy']);
});

test('un reintegro de débito va a la cuenta original, se vincula y respeta los límites',()=>{
    const book=E.empty(), date=book.metadata.cutoffDate;
    book.accounts=[{id:'old',openingBalance:100_000},{id:'new',openingBalance:200_000}];
    E.addMovement(book,{id:'buy',type:'expense',debitCardId:'debit',accountId:'old',date,amount:40_000});
    const refund={id:'refund',type:'income',promoAction:'refund',debitCardId:'debit',accountId:'new',
        purchaseId:'buy',refundDestination:'bank',date,amount:20_000};
    assert.throws(()=>E.addMovement(book,{...refund,debitCardId:'other'}),/Compra y destino/);
    E.addMovement(book,refund);
    assert.throws(()=>E.addMovement(book,refund),/ya existe/);
    assert.throws(()=>E.addMovement(book,{...refund,id:'over',amount:20_001}),/superior/);
    assert.deepEqual(debitActivity(book.transactions,'debit').refunds.map(t=>t.id),['refund']);
    assert.equal(E.accountBalance(book,'old'),80_000);
    assert.equal(E.accountBalance(book,'new'),200_000);
    assert.throws(()=>E.undo(book,'buy'),/reintegro/);
});

test('plantillas e ilustraciones se conservan en respaldo privado y quedan fuera del documental',()=>{
    const catalog=P.empty();
    const old={id:'legacy',name:'Débito ficticio',bank:'Ficticio',accountId:'bank'};
    const updated=debitProfile(old,{accountId:'bank',template:'eko-debit',artwork:'data:image/jpeg;base64,AA=='},[{id:'bank'}]);
    catalog.debitCards=[old, {...updated,id:'new'}];
    const restored=P.restorePrivateCatalog({schemaVersion:P.PRIVATE_CATALOG_SCHEMA,catalog},[{id:'bank'}]);
    assert.deepEqual(restored.debitCards,catalog.debitCards);
    assert.ok(!JSON.stringify(P.exportCatalog(restored)).includes('artwork'));
});

test('cambiar tipo exige un instrumento sin historial y un saldo de apertura conciliado',()=>{
    const book=E.empty();
    const card={id:'card',currentDebt:0,statements:[]};
    assert.doesNotThrow(()=>assertUnusedCard(book,card,'credit'));
    assert.throws(()=>assertUnusedCard(book,{...card,currentDebt:null},'credit'),/saldo sin confirmar/);
    book.transactions=[{id:'old',debitCardId:'card',historical:true,voided:true}];
    assert.throws(()=>assertUnusedCard(book,card,'debit'),/historial/);
});
