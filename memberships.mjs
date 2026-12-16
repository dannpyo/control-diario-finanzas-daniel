export const olimpia = {
    id: 'club-olimpia', type: 'membership', name: 'Club Olimpia',
    source: 'https://www.clubolimpia.com.py/red-de-beneficios'
};
export const stackingLabels = {unknown:'Acumulación por verificar', no:'No acumulable', yes:'Acumulable según documentación'};
export const stackingLabel = p => stackingLabels[p.stacking==='yes'&&!p.source?'unknown':p.stacking||'unknown'];
export const memberOffer = p => Boolean(p.providerId && !p.bank);
export const hasMemberDates = p => Boolean(p.eligibleDates?.length || p.startDate && p.endDate);
export const providers = catalog => [...new Map([olimpia,...(catalog.providers||[])].map(p=>[p.id,p])).values()];
export const providerName = (catalog,p) => providers(catalog).find(v=>v.id===p.providerId)?.name || p.bank;
const named = value => typeof value==='string' && Boolean(value.trim());
const money = value => Number.isSafeInteger(value) && value>=0;
export const isoDate = value => typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;

export function validateProviders(input, known=[]) {
    if (input.providers!==undefined && !Array.isArray(input.providers)) throw Error('Lista de proveedores inválida');
    const registry=new Map([olimpia,...known].map(p=>[p.id,p]));
    const seen=new Set();
    for(const p of input.providers||[]){
        if(!p || !named(p.id)||!named(p.name)||!['membership','bank'].includes(p.type)
            || seen.has(p.id)||registry.has(p.id)&&registry.get(p.id).type!==p.type) throw Error('Proveedor inválido o duplicado');
        seen.add(p.id);
        registry.set(p.id,p);
    }
    for(const p of input.promotions){
        const provider=registry.get(p?.providerId);
        if(p?.providerId && (!provider || (provider.type==='membership' ? p.bank || p.type!=='discount' : !p.bank)))
            throw Error('Proveedor incompatible con el beneficio');
        if(p?.stacking!=null && !Object.hasOwn(stackingLabels,p.stacking))throw Error('Acumulación inválida');
        if(p?.memberCategories!=null && (!Array.isArray(p.memberCategories)||!p.memberCategories.every(named)))
            throw Error('Categorías de socio inválidas');
    }
}

export function validMembership(m){
    return m && named(m.id) && named(m.providerId) && typeof m.active==='boolean' && isoDate(m.start)
        && (m.expiry==null||isoDate(m.expiry)&&m.expiry>=m.start)
        && ['monthly','annual'].includes(m.frequency) && (m.fee==null || money(m.fee))
        && (m.category==null||typeof m.category==='string');
}
export function eligibleMember(catalog,p,date) {
    return (catalog.memberships||[]).filter(m=>m.providerId===p.providerId && m.active && m.start<=date
        && (!m.expiry||date<=m.expiry) && (!p.memberCategories?.length||p.memberCategories.includes(m.category)));
}
export function validateLedger(catalog) {
    const memberships=catalog.memberships??[], entries=catalog.memberEntries??[];
    if(!Array.isArray(memberships)||!Array.isArray(entries))throw Error('Respaldo de membresías inválido');
    const ids=new Set(), keys=new Set();
    for(const m of memberships){
        if(!validMembership(m)||ids.has(m.id)||!providers(catalog).some(p=>p.id===m.providerId&&p.type==='membership'))
            throw Error('Membresía inválida o duplicada');
        ids.add(m.id);
    }
    for(const e of entries){
        const m=memberships.find(m=>m.id===e?.membershipId);
        if(!m || !named(e.id)||keys.has(e.id)||!isoDate(e.date)||!money(e.amount)||!['discount','fee'].includes(e.kind))
            throw Error('Registro de membresía inválido o duplicado');
        if(e.kind==='fee' && (typeof e.period!=='string'||!/^\d{4}(-(?:0[1-9]|1[0-2]))?$/.test(e.period)))throw Error('Periodo de cuota inválido');
        if(e.kind==='discount' && (!named(e.reference)||!catalog.promotions.some(p=>memberOffer(p)&&p.id===e.promotionId&&p.providerId===m.providerId)))
            throw Error('Descuento sin beneficio o referencia');
        keys.add(e.id);
    }
    if(new Set(entries.map(entryKey)).size!==entries.length)throw Error('Ya registraste ese comprobante o cuota');
}
function entryKey(e){
    return JSON.stringify(e.kind==='fee'?[e.membershipId,'fee',e.period]:[e.membershipId,e.date,e.reference.trim().toLowerCase()]);
}
export function appendEntry(catalog,e){
    const next={...catalog,memberEntries:[...(catalog.memberEntries||[]),e]};
    validateLedger(next);
    return next;
}
export function memberSavings(catalog,period){
    let discounts=0, fees=0;
    for(const e of catalog.memberEntries||[])if(e.date.startsWith(period)){
        if(e.kind==='discount')discounts+=e.amount;
        else fees+=e.amount;
    }
    return {discounts,fees,net:discounts-fees};
}
