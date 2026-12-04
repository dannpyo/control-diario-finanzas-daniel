import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../engine.mjs';
import * as P from '../promotions.mjs';
import {classify,compatibility,estimatePromotion,nextDate,searchCatalog,sortPromotions} from '../promo-search.mjs';

const today='2026-01-05';
const debit={id:'d',method:'debit',name:'Débito ficticio',bank:'Banco ficticio',brand:'Visa',accountId:'a'};
const credit={id:'c',method:'credit',name:'Crédito ficticio',bank:'Banco ficticio',brand:'Visa',creditLimit:1_000_000,
    reportedAvailable:1_000_000,currentDebt:0,commercialStatus:'active',graceConditionsVerified:true,closingDay:25,dueDay:10};
const promo=(fields={})=>({id:'promo',merchant:'Óptica Aurora ficticia',bank:'Banco ficticio',category:'Ópticas',
    type:'rebate',percent:20,paymentMethod:'both',eligibleBrands:['Visa'],verification:'verified',capScope:'customer',
    monthlyCap:30_000,creditDays:5,startDate:today,endDate:'2026-01-20',...fields});
const book=()=>{
    const state=E.empty();
    state.metadata.cutoffDate=today;
    state.accounts=[{id:'a',name:'Cuenta ficticia',openingBalance:300_000}];
    state.cards=[credit];
    return state;
};

test('normaliza categorías y subcategorías a partir del catálogo original',()=>{
    const pairs=[['Estación de servicio','fuel'],['nafta y carburantes','fuel'],['Mayorista','grocery'],['Frigorífico','grocery'],
        ['Medicamentos','pharmacy'],['Delivery','food'],['Heladería','food'],['Indumentaria','fashion'],['Aerolíneas','travel'],
        ['Odontología','health'],['Electrónica','tech'],['Barberías','beauty'],['Muebles','home'],['Neumáticos','vehicles'],
        ['Gimnasio','entertainment'],['Cursos','education'],['Origen diverso','other'],['Farmacias y restaurantes','other']];
    for(const [category,id] of pairs){
        const promotion=promo({category});
        assert.equal(classify(promotion).category,id,category);
        assert.equal(promotion.category,category);
    }
    assert.deepEqual(classify(promo({category:null,productKind:'medication'})),{category:'pharmacy',subcategory:'Medicamentos'});
    assert.equal(classify(promo({category:null})).category,'other');
    assert.deepEqual(classify(promo(),{promo:{category:'beauty',subcategory:'Perfumería'}}),{category:'beauty',subcategory:'Perfumería'});
});

test('búsqueda sin acentos o mayúsculas en banco, categoría, producto, sucursal y palabras clave',()=>{
    const p=promo({subcategory:'Lentes',products:['Antirreflejo'],branches:['Ñu Guasú'],keywords:['Monturas']});
    const find=query=>searchCatalog([p],[debit],{query,range:'today'},today).items.length;
    assert.equal(find('OPTICA FICTICIO salud NU GUASU antirreflejo monturas lentes'),1);
    assert.equal(find('óptica Ñu Guasú'),1);
    assert.equal(find('OFERTA NO PRESENTE'),0);
});

test('combina filtros, cuenta por categoría y evita contar promociones repetidas',()=>{
    const pharma=promo({id:'a',category:'Farmacias',paymentMethod:'debit',branches:['Centro ficticio']});
    const health=promo({id:'b',branches:['Centro ficticio']});
    const other=promo({id:'c',bank:'Otro ficticio',category:null,branches:['Centro ficticio']});
    const future=promo({id:'d',category:'Supermercados',startDate:'2026-01-06',branches:['Centro ficticio']});
    const catalog=[pharma,health,other,future,pharma];
    let result=searchCatalog(catalog,[debit,credit],{range:'today',bank:'BANCO FICTICIO',branch:'centro',onlyMine:true,category:'pharmacy'},today);
    assert.deepEqual(result.items.map(i=>i.promotion.id),['a']);
    assert.equal(result.counts.pharmacy,1);
    assert.equal(result.counts.health,1);
    assert.equal(result.counts.all,2);
    assert.deepEqual(result.subcategories,[['farmacias','Farmacias']]);
    result=searchCatalog(catalog,[debit,credit],{range:'tomorrow',card:'credit:c',min:'10',verification:'verified'},today);
    assert.deepEqual(result.items.map(i=>i.promotion.id),['b','d']);
    assert.equal(nextDate({...future,excludedDates:['2026-01-06']},today),'2026-01-07');
});

test('los catálogos nuevos se clasifican al consultar y conservan el esquema de intercambio',()=>{
    const p=promo({category:'Estaciones de servicio'});
    const catalog=P.merge(P.empty(),{schemaVersion:P.SCHEMA,banks:[p.bank],sources:[],promotions:[p]},today);
    const result=searchCatalog(catalog.promotions,[debit],{range:'all',category:'fuel'},today);
    assert.equal(result.items.length,1);
    assert.equal(P.exportCatalog(catalog).promotions[0].category,'Estaciones de servicio');
    assert.equal(catalog.promotions[0].category,'Estaciones de servicio');
});

test('compatibilidad confirmada y pendiente se distinguen de incompatibilidad conocida',()=>{
    assert.equal(compatibility(promo({paymentMethod:'debit'}),credit),null);
    assert.equal(compatibility(promo({paymentMethod:'debit'}),debit),'confirmed');
    assert.equal(compatibility(promo({paymentMethod:'credit'}),credit),'confirmed');
    assert.equal(compatibility(promo({verification:'pending'}),credit),'pending');
    assert.equal(compatibility(promo(),{...credit,brand:null}),'pending');
    assert.equal(compatibility(promo(),{...credit,brand:'Otra'}),null);
});

test('el comparador aplica bases distintas, topes compartidos y reservas sin modificar el libro',()=>{
    const s=book();
    const p=promo({type:'combined',directPercent:20,percent:10,rebateBase:'charged',purchaseCapBase:'original'});
    const context={amount:100_000,date:today};
    const before=structuredClone(s);
    const first=estimatePromotion(s,p,credit,context,today);
    assert.equal(first.quote.direct,20_000);
    assert.equal(first.quote.rebate,8_000);
    assert.equal(first.quote.final,72_000);
    assert.equal(first.reserve,80_000);
    assert.deepEqual(s,before);

    E.addMovement(s,{type:'expense',accountId:'a',amount:1_000,date:today,promoAction:'purchase',
        promotionId:p.id,promotionScopeKey:P.scopeKey(p,debit),capBenefitKind:'rebate',expectedRefund:27_000});
    const capped=estimatePromotion(s,p,credit,context,today);
    assert.equal(capped.quote.rebate,3_000);
    assert.equal(capped.quote.remaining,3_000);
    assert.equal(estimatePromotion(s,p,debit,context,today).reserve,0);
});

test('el ahorro no se calcula con condiciones pendientes, ni se ofrece disponibilidad sin fondos',()=>{
    const s=book();
    const unknown=estimatePromotion(s,promo({requiresBranchConfirmation:true}),debit,{amount:100_000,date:today},today);
    assert.equal(unknown.quote,null);
    assert.match(unknown.conditions.join(' '),/sucursal/);
    const short=estimatePromotion(s,promo(),debit,{amount:500_000,date:today},today);
    assert.match(short.availability,/Sin disponibilidad/);
    const next=estimatePromotion(s,promo(),debit,{amount:100_000,date:'2026-01-06'},today);
    assert.match(next.conditions.join(' '),/fecha de compra/);
    assert.equal(E.balance(s),300_000);
});

test('ordenar por tasa no suma bases distintas y los ahorros pendientes no ganan',()=>{
    const a=promo({id:'a',merchant:'A',type:'combined',directPercent:20,percent:15});
    const b=promo({id:'b',merchant:'B',percent:25});
    const items=[a,b].map(promotion=>({promotion}));
    assert.equal(sortPromotions(items,'rate')[0].promotion.id,'b');
    assert.equal(sortPromotions(items,'saving',new Map([['a',500]]))[0].promotion.id,'a');
});
