import * as P from './promotions.mjs';
import * as E from './engine.mjs';

import {memberOffer,providerName,hasMemberDates} from './memberships.mjs';

export const categories = [
    ['fuel','Combustible','fuel','amber',[['Estaciones de servicio','estacion(?:es)? de servicio|gasolineras?'],['Nafta y carburantes','nafta|gasolina|combustibles?|carburantes?|diesel']]] ,
    ['grocery','Supermercados','basket','emerald',[['Mayoristas','mayoristas?'],['Despensas y frigoríficos','despensas?|frigorificos?|carnicerias?'],['Supermercados','supermercados?|minimercados?|almacenes?|grocery']]] ,
    ['pharmacy','Farmacias','pill','blue',[['Medicamentos','medicamentos?|medications?|productos farmaceuticos'],['Farmacias','farmacias?|boticas?']]] ,
    ['food','Gastronomía','fork','amber',[['Cafeterías y heladerías','cafeterias?|cafes?|heladerias?'],['Delivery','delivery|pedidos a domicilio'],['Restaurantes','gastronomia|restaurantes?|pizzerias?|comida rapida|parrilladas?']]] ,
    ['fashion','Ropa y calzado','shirt','violet',[['Calzado','calzados?|zapaterias?|zapatos?'],['Accesorios','accesorios? de moda|accesorios?'],['Indumentaria','ropa|indumentaria|moda|vestimenta']]] ,
    ['travel','Viajes y turismo','plane','blue',[['Alojamiento','hoteles?|hostales?|alojamiento'],['Vuelos','aerolineas?|vuelos?|pasajes'],['Agencias y turismo','agencias?( de viajes?)?|viajes?|turismo']]] ,
    ['health','Salud','health','emerald',[['Ópticas','opticas?|anteojos?|lentes'],['Odontología','odontologia|dentistas?|dentales?'],['Laboratorios','laboratorios?|analisis clinicos'],['Clínicas y consultas','salud|clinicas?|hospitales?|medicina|consultations?|consultas?|diagnostic(os?)?']]] ,
    ['tech','Tecnología','devices','blue',[['Telefonía','telefonia|celulares?|smartphones?'],['Informática y electrónica','tecnologia|informatica|electronica|electronic[ao]s?|computadoras?|notebooks?']]] ,
    ['beauty','Belleza y cuidado personal','beauty','violet',[['Peluquerías y barberías','peluquerias?|barberias?'],['Estética y perfumería','estetica|belleza|cuidado personal|perfumerias?|cosmeticos?']]] ,
    ['home','Hogar y electrodomésticos','home','amber',[['Muebles y decoración','muebles?|decoracion|hogar'],['Electrodomésticos','electrodomesticos?']]] ,
    ['vehicles','Vehículos y mantenimiento','vehicle','slate',[['Neumáticos y repuestos','neumaticos?|repuestos?'],['Talleres','talleres?|mantenimiento|vehiculos?|automotores?']]] ,
    ['entertainment','Entretenimiento y deportes','event','violet',[['Cine y eventos','cine|cines|eventos?|espectaculos?|entretenimiento'],['Gimnasios y deportes','gimnasios?|deportes?|deportivos?|fitness']]] ,
    ['education','Educación','book','blue',[['Cursos e instituciones','educacion|cursos?|universidades?|colegios?|institutos?'],['Librerías','librerias?|material escolar']]] ,
    ['other','Otros','more','slate',[]]
].map(([id,label,glyph,color,rules])=>({
    id,label,glyph,color,rules:rules.map(([subcategory,terms])=>[subcategory,new RegExp('(?:^| )(' + terms + ')(?: |$)')])
}));

export const categoryLabel = id => categories.find(c=>c.id===id)?.label || 'Otros';
const fold = text => P.norm(text).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const texts = value => Array.isArray(value)?value.filter(v=>typeof v==='string') : typeof value==='string'?[value]:[];
const subcategoryText = p => texts(p.subcategory)[0] || texts(p.subcategories)[0] || '';

export function classify(p, overrides={}) {
    const override = overrides && Object.hasOwn(overrides,p.id)?overrides[p.id]:null;
    if (categories.some(c=>c.id===override?.category)) {
        return {category:override.category,subcategory:texts(override.subcategory)[0]||''};
    }
    const original = subcategoryText(p);
    const levels = [
        [p.category,original,...texts(p.categoryAliases)],
        [p.product,p.productKind,p.service,...texts(p.products),...texts(p.services)]
    ];
    for (const fields of levels) {
        const text = fold(fields.join(' '));
        const match = [];
        for (const option of categories) {
            const rule = option.rules.find(([,pattern])=>pattern.test(text));
            if (rule) match.push({category:option.id,subcategory:original||rule[0]});
        }
        if (match.length===1) return match[0];
        if (match.length>1) break;
    }
    return {category:'other',subcategory:original};
}

export const dateFilters = [
    ['today','Hoy'],['tomorrow','Mañana'],['week','Próximos 7 días'],['month','Este mes'],
    ['all','Todas las promociones'],['upcoming','Próximas'],['ending','Próximas a vencer']
];

export function nextDate(p, today) {
    if (['archived','inactive'].includes(p.status) || memberOffer(p)&&!hasMemberDates(p)) return null;
    const start=p.startDate>today?p.startDate:today;
    if (!start || p.endDate&&p.endDate<start) return null;
    if (p.eligibleDates?.length) return [...p.eligibleDates].sort().find(d=>d>=start&&P.validDate(p,d))||null;
    const attempts = 7 * ((p.excludedDates?.length||0)+1);
    for(let i=0;i<attempts;i++){
        const date=E.addDays(start,i);
        if(p.endDate&&date>p.endDate)break;
        if(P.validDate(p,date))return date;
    }
    return null;
}

export const instrumentKey = c => (c.method||'credit')+':'+c.id;

export function compatibility(p, instrument) {
    const method = instrument.method||'credit';
    if (memberOffer(p) || P.norm(p.bank)!==P.norm(instrument.bank)
        || p.paymentMethod&&p.paymentMethod!=='both'&&p.paymentMethod!==method) return null;
    if (P.eligible(p,instrument)) {
        const restrictionsKnown = [p.eligibleCards,p.eligibleLevels,p.eligibleBrands].some(Array.isArray);
        return p.verification==='verified' && p.paymentMethod && restrictionsKnown ? 'confirmed' : 'pending';
    }
    // An incomplete product/brand in the local card cannot confirm restricted eligibility.
    const withoutUnknown = {...p};
    if (!instrument.brand) withoutUnknown.eligibleBrands=null;
    if (![instrument.level,instrument.category,instrument.product,instrument.productCategory].some(Boolean)) {
        withoutUnknown.eligibleLevels=null;
    }
    return P.eligible(withoutUnknown,instrument)?'pending':null;
}

export const highestRate = p => Math.max(-1,...[
    p.percent,p.directPercent,p.directMaxPercent,p.maxAdvertisedPercent,...Object.values(p.rateByModality||{})
].filter(Number.isFinite));

export function matchesSearch(p, classification, query, provider='') {
    if (!fold(query)) return true;
    const index = fold([provider,p.merchant,...texts(p.merchants),p.bank,p.category,categoryLabel(classification.category),
        classification.subcategory,p.subcategory,...texts(p.subcategories),...texts(p.categoryAliases),
        p.product,p.productKind,...texts(p.products),p.service,...texts(p.services),
        ...texts(p.branches),...Object.entries(p.branchDirectory||{}).flatMap(([merchant,branches])=>[merchant,...texts(branches)]),
        ...texts(p.keywords),...texts(p.tags),p.description,p.conditions].join(' '));
    return fold(query).split(' ').every(term=>index.includes(term)
        || P.merchantMatches(p,term,true) || P.branchMatches(p,term));
}

function matchesDate(entry, today, range) {
    const {promotion:p,next} = entry;
    if (!range||range==='all') return true;
    if(memberOffer(p)&&!hasMemberDates(p))return false;
    if (range==='today') return next===today;
    if (range==='tomorrow') return P.validDate(p,E.addDays(today,1));
    if (range==='week') return next && next<=E.addDays(today,6);
    if (range==='month') return next?.slice(0,7)===today.slice(0,7);
    if (range==='upcoming') return next && next>today;
    if (range==='ending') return next && p.endDate && p.endDate<=E.addDays(today,3);
    return true;
}

function validity(p,today) {
    if (['archived','inactive'].includes(p.status)) return 'archived';
    if (p.endDate && p.endDate<today) return 'expired';
    if (p.startDate && p.startDate>today) return 'future';
    return 'active';
}

export function searchCatalog(promotions, instruments, filters, today, overrides={}, catalog={}) {
    const counts=Object.fromEntries([['all',0],...categories.map(c=>[c.id,0])]);
    const subcategories=new Map(), hits=[], seen=new Set();
    for (const p of promotions) {
        if (seen.has(p.id)) continue;
        seen.add(p.id);
        if (filters.provider && (p.providerId||'bank:'+P.norm(p.bank))!==filters.provider
            || filters.bank && P.norm(p.bank)!==P.norm(filters.bank)
            || filters.type && p.type!==filters.type
            || filters.verification && (p.verification==='verified'?'verified':'pending')!==filters.verification
            || filters.validity && validity(p,today)!==filters.validity
            || filters.min && highestRate(p)<Number(filters.min)
            || filters.merchant && !P.merchantMatches(p,filters.merchant,true)
            || filters.branch && !P.branchMatches(p,filters.branch,filters.merchant)) continue;
        const classification=classify(p,overrides);
        if (!matchesSearch(p,classification,filters.query,providerName(catalog,p))) continue;
        if(filters.onDate&&(memberOffer(p)&&!hasMemberDates(p)||!P.validDate(p,filters.onDate)))continue;
        const next=nextDate(p,filters.onDate||today);
        const item={promotion:p,next,...classification,contacts:[]};
        if (!matchesDate(item,today,filters.range)) continue;
        item.contacts=instruments.map(card=>({card,status:compatibility(p,card)})).filter(match=>match.status);
        if (filters.card && !item.contacts.some(({card})=>instrumentKey(card)===filters.card)
            || filters.onlyMine&&!item.contacts.length) continue;
        const inCategory=!filters.category||item.category===filters.category;
        if (inCategory && item.subcategory) subcategories.set(fold(item.subcategory),item.subcategory);
        if (filters.subcategory&&fold(item.subcategory)!==filters.subcategory) continue;
        counts.all++;
        counts[item.category]++;
        if(inCategory) hits.push(item);
    }
    return {items:hits,counts,subcategories:[...subcategories].sort((a,b)=>a[1].localeCompare(b[1],'es'))};
}

export function sortPromotions(items, order, savings=new Map()) {
    const compare = (a,b) => {
        if (order==='saving') return (savings.get(b.promotion.id)??-1)-(savings.get(a.promotion.id)??-1);
        if (order==='rate') return highestRate(b.promotion)-highestRate(a.promotion);
        if (order==='end') {
            const deadline=item=>item.next && item.promotion.endDate || '9999';
            return deadline(a).localeCompare(deadline(b));
        }
        if (order==='next') return (a.next||'9999').localeCompare(b.next||'9999');
        if (order==='bank') return P.norm(a.promotion.bank).localeCompare(P.norm(b.promotion.bank),'es');
        return 0;
    };
    return [...items].sort((a,b)=>compare(a,b)||P.norm(a.promotion.merchant).localeCompare(P.norm(b.promotion.merchant),'es'));
}

export function estimatePromotion(book, p, card, context, today) {
    const {amount,date}=context;
    const warnings=[];
    if (compatibility(p,card)!=='confirmed') warnings.push('Compatibilidad por verificar');
    const merchant=context.merchant || (!p.merchants?.length?p.merchant:'');
    const quote=P.quote(book,p,card,{...context,amount,date,merchant});
    if (!quote.valid) warnings.push('Fuera de vigencia, comercio o importe mínimo');
    // Un tope agotado es un resultado conocido. Las demás advertencias requieren datos antes de mostrar el importe.
    const conditions=[...new Set([...warnings,...quote.warnings])].filter(w=>w!=='Tope de compras agotado');
    if (conditions.length) return {quote:null,conditions,availability:'Por verificar',reserve:null};
    const reserve=card.method==='debit'?0:quote.charge;
    const cashWarnings=quote.warnings.filter(w=>w==='Tope de compras agotado');
    if (date!==today) cashWarnings.push('Revalidá saldos y condiciones en la fecha de compra');
    const accountId=card.method==='debit'?card.accountId:context.accountId;
    if (quote.charge>0) {
        if (card.method==='debit' && !book.accounts.some(a=>a.id===accountId&&!a.archived)) {
            cashWarnings.push('Cuenta de débito sin disponibilidad confirmada');
        } else try {
            const movement={type:'expense',amount:quote.charge,date,accountId,budgetId:context.budgetId,
                ...(card.method==='debit'?{}:{cardId:card.id,cardAction:'purchase'})};
            if(card.method!=='debit')cashWarnings.push(...E.purchaseWarnings(book,movement));
            const after=E.simulate(book,movement,today);
            if(after.raw<0)cashWarnings.push('Liquidez insuficiente después de reservas y obligaciones');
            const budget=after.budgets.find(b=>b.id===context.budgetId);
            if(budget&&E.spent(book,budget)+quote.charge>budget.amount)cashWarnings.push('Supera el presupuesto elegido');
        } catch(error) {
            cashWarnings.push(error.message);
        }
    }
    const unavailable=cashWarnings.some(w=>/insuficiente|supera el presupuesto|tope de compras agotado/i.test(w));
    return {quote,conditions:[...new Set(cashWarnings)],reserve,
        availability:unavailable?'Sin disponibilidad confirmada para este importe':cashWarnings.length?'Por verificar':'Disponible según tus registros'};
}
