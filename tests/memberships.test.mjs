import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../promotions.mjs';
import * as B from '../memberships.mjs';
import {membershipQuote} from '../member-ui.mjs';
import {searchCatalog} from '../promo-search.mjs';

const day='2026-01-08';
const provider={id:'club-prueba',name:'Club de prueba',type:'membership'};
const offer={id:'cine',providerId:provider.id,merchant:'Cine ficticio',type:'discount',category:'Cine',
    percent:12,startDate:'2026-01-01',endDate:'2026-12-31',source:'Documento ficticio',verification:'verified',perPurchaseCap:8000};
const member={id:'socia',providerId:provider.id,active:true,category:'General',start:day,expiry:null,frequency:'annual',fee:20000};
const json=(promotions=[],providers=[])=>({schemaVersion:P.SCHEMA,banks:[],sources:[],providers,promotions});
const catalog=()=>({...P.merge(P.empty(),json([offer],[provider]),day),memberships:[member]});

test('catálogo anterior y proveedor importado parcialmente conservan datos e identificadores',()=>{
    const old={schemaVersion:P.SCHEMA,sources:[],banks:['Banco A'],promotions:[{id:'p',bank:'Banco A',type:'discount',merchant:'Comercio A'}]};
    const base=P.merge(P.empty(),old,day), before=structuredClone(base);
    const registered=P.merge(base,json([],[provider]),day);
    const mixed=P.merge(registered,json([offer]),day);
    assert.deepEqual(base,before);
    assert.deepEqual(mixed.promotions,[...base.promotions,offer]);
    assert.deepEqual(P.merge(mixed,json([offer]),day),mixed);
    assert.deepEqual(P.validate(P.exportCatalog(mixed)).promotions,mixed.promotions);
    assert.throws(()=>P.merge(mixed,json([{...offer,providerId:B.olimpia.id}]),day));
    assert.throws(()=>P.merge(mixed,json([],[{...provider,type:'bank'}]),day));
    assert.throws(()=>P.validate(json([{...offer,providerId:'ausente'}])));
});
test('filtros y comparación admiten al socio sin tarjeta y exigen membresía vigente y categoría',()=>{
    const c=catalog(), p={...offer,memberCategories:['General']};
    assert.equal(P.eligible(p,{bank:undefined}),false);
    const hits=searchCatalog(c.promotions,[],{provider:provider.id,query:'club prueba',range:'today',type:'discount'},day,{},c);
    assert.equal(hits.items.length,1);
    assert.equal(searchCatalog(c.promotions,[],{onDate:'2027-01-01'},day,{},c).items.length,0);
    assert.deepEqual(membershipQuote(c,p,{date:day,amount:100000}),{direct:8000,net:92000});
    for(const change of [{active:false},{expiry:'2026-01-07'},{category:'Otra'},{start:'2026-02-01'}]){
        assert.ok(membershipQuote({...c,memberships:[{...member,...change}]},p,{date:day,amount:100000}).warning);
    }
});
test('ningún estado de acumulación suma descuentos y las condiciones desconocidas quedan pendientes',()=>{
    for(const stacking of ['yes','no','unknown',null]){
        assert.equal(membershipQuote(catalog(),{...offer,stacking},{date:day,amount:10000}).direct,1200);
    }
    assert.equal(B.stackingLabel({...offer,source:null,stacking:'yes'}),'Acumulación por verificar');
    for(const change of [{perPurchaseCap:null},{verification:'pending'},{source:null},{endDate:null},{branches:['Otra']},{monthlyCap:4000}]){
        assert.ok(membershipQuote(catalog(),{...offer,...change},{date:day,amount:10000}).warning);
    }
    assert.throws(()=>P.validate(json([{...offer,stacking:'siempre'}],[provider])));
});
test('ahorro por fecha de cobro, cuota anual una sola vez y respaldo privado íntegro',()=>{
    const discount={id:'a',kind:'discount',membershipId:member.id,date:day,promotionId:offer.id,amount:5500,reference:'Intento local'};
    const fee={id:'b',kind:'fee',membershipId:member.id,date:'2026-02-03',period:'2026',amount:20000};
    let c=B.appendEntry(catalog(),discount);
    c=B.appendEntry(c,fee);
    assert.deepEqual(B.memberSavings(c,'2026-01'),{discounts:5500,fees:0,net:5500});
    assert.deepEqual(B.memberSavings(c,'2026'),{discounts:5500,fees:20000,net:-14500});
    assert.throws(()=>B.appendEntry(c,{...discount,id:'otra',reference:' intento LOCAL '}));
    assert.throws(()=>B.appendEntry(c,{...fee,id:'otra',date:'2026-02-05'}));
    assert.deepEqual(P.restorePrivateCatalog({schemaVersion:P.PRIVATE_CATALOG_SCHEMA,catalog:c},[]),c);
    assert.equal(P.exportCatalog(c).memberships,undefined);
    assert.equal(P.exportCatalog(c).memberEntries,undefined);
    const updated=P.merge(c,json([{...offer,percent:25}]),day);
    assert.deepEqual(B.memberSavings(updated,'2026'),B.memberSavings(c,'2026'));
});

test('proveedor bancario explícito y fechas documentadas de socio',()=>{
    const bank={id:'banco-ficticio',name:'Banco de prueba',type:'bank'};
    const banking={id:'tarjeta',bank:bank.name,providerId:bank.id,merchant:'Comercio ficticio',type:'discount',percent:5};
    const input={...json([banking],[bank]),banks:[bank.name]};
    const mixed=P.merge(catalog(),input,day);
    assert.deepEqual(mixed.promotions,[offer,banking]);
    assert.equal(P.eligible(banking,{bank:bank.name}),true);
    const undated={...offer,startDate:null,endDate:null};
    assert.equal(searchCatalog([undated],[],{range:'today'},day).items.length,0);
    assert.equal(searchCatalog([undated],[],{range:'all'},day).items.length,1);
    assert.equal(membershipQuote(mixed,{...undated,eligibleDates:[day]},{date:day,amount:10000}).direct,1200);
});
