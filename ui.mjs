const paths = {
    home:'<path d="m3 10 9-7 9 7v10H3zM9 20v-7h6v7"/>',
    activity:'<path d="M4 6h16M4 12h16M4 18h16M7 3v6m10 0v6M7 15v6"/>',
    calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2"/>',
    card:'<rect x="2.5" y="5" width="19" height="14" rx="3"/><path d="M3 10h18M6 15h4"/>',
    more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
    bank:'<path d="m3 8 9-5 9 5zM5 10v8m5-8v8m4-8v8m5-8v8M3 21h18"/>',
    wallet:'<path d="M20 8V5H5a2 2 0 0 0 0 4h15v11H5a2 2 0 0 1-2-2V7m17 5h-5v4h5"/>',
    goal:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    plus:'<path d="M12 5v14M5 12h14"/>',
    minus:'<path d="M5 12h14"/>',
    transfer:'<path d="M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4"/>',
    edit:'<path d="m4 18-1 3 4-1L20 7l-3-3ZM15 6l3 3"/>',
    tags:'<path d="M3 4h7l11 11-6 6L3 9z"/><circle cx="7" cy="7" r="1"/>',
    shield:'<path d="m12 3 8 4v6c0 4-4 7-8 9-4-2-8-5-8-9V7z"/><path d="m8 12 3 3 5-5"/>',
    eye:'<path d="M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>',
    settings:'<path d="M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-7 2v4"/>',
    back:'<path d="m12 5-7 7 7 7M5 12h15"/>',
    fuel:'<path d="M4 21V4h10v17M2 21h14M6 7h6v5H6m8 4h2l2 2h2v-7l-3-4m3 4h-2V8"/>',
    basket:'<path d="m3 10 2 10h14l2-10zM7 10l3-6m7 6-3-6M9 13v4m6-4v4"/>',
    pill:'<path d="M6 9l6-6a5 5 0 0 1 7 7l-6 6a5 5 0 1 1-7-7zm2-2 7 7"/>',
    fork:'<path d="M5 3v6a3 3 0 0 0 6 0V3m-3 0v18m11-18v18m0-18c-3 2-4 6-4 10h4"/>',
    shirt:'<path d="m9 4-5 2-2 5 4 2 1-2v9h10v-9l1 2 4-2-2-5-5-2a3 3 0 0 1-6 0z"/>',
    plane:'<path d="m3 13 8-2V5a2 2 0 0 1 4 0v6l6 2v2l-6-1v4l2 2-4-1-4 1 2-2v-4l-8 1z"/>',
    health:'<path d="M12 20 4 12a5 5 0 1 1 8-6 5 5 0 1 1 8 6zM4 11h4l2-3 3 6 2-3h5"/>',
    devices:'<path d="M3 16V5h18v11M1 19h22M8 16h8"/><rect x="3" y="5" width="18" height="11" rx="1"/>',
    beauty:'<path d="M12 2c0 6-4 10-9 10 5 0 9 4 9 10 0-6 4-10 9-10-5 0-9-4-9-10z"/>',
    vehicle:'<path d="m5 10 2-5h10l2 5 2 3v5H3v-5zM6 14h2m8 0h2M5 18v2m14-2v2M5 10h14"/>',
    event:'<path d="M4 6h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4zm8 0v3m0 2v2m0 2v3"/>',
    book:'<path d="M12 20c-3-2-6-2-10-2V4c4 0 7 0 10 2 3-2 6-2 10-2v14c-4 0-7 0-10 2zm0-14v14"/>',
    download:'<path d="M12 3v12m-4-4 4 4 4-4M4 17v4h16v-4"/>'
};
export const iconNames = {bank:'Banco',wallet:'Billetera',goal:'Objetivo',card:'Tarjeta',tags:'Compras',calendar:'Calendario'};
export function icon(name) {
    return `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name] || paths.wallet}</svg>`;
}

export function displayDates(value) {
    return String(value ?? '').replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g,'$3/$2/$1');
}

export const colors = {emerald:'Esmeralda', blue:'Azul', violet:'Violeta', amber:'Ámbar', slate:'Pizarra'};
export const tone = value => Object.hasOwn(colors,value) ? value : 'emerald';

const statusLabels = {
    active:'Activa', blocked:'Bloqueada', closed:'Dada de baja', unconfirmed:'Por confirmar',
    verified_zero:'Saldo anterior conciliado en cero', active_debt:'Deuda pendiente',
    settlement_paid_residual_pending:'Remanente por verificar', pending:'Pendiente',
    progress:'En progreso', completed:'Completado', paused:'En pausa', paid:'Pagado',
    cancelled:'Cancelado', archived:'Archivado', inactive:'Inactiva', resolved:'Resuelto',
    verified:'Verificada', expected:'Previsto', estimated:'Estimado', review:'En revisión',
    confirmed:'Confirmado', credited:'Acreditado', partial:'Parcial', expired:'Vencida',
    not_applied:'No aplicado', statement_reviewed:'Extracto revisado', historic:'Histórico',
    high:'Alta', medium:'Media', low:'Baja', essential:'Esencial', usual:'Habitual',
    refinanced:'Refinanciado', open:'Pendiente', not_applicable:'Sin reintegro',
    informed:'Informado', scheduled:'Programado', reconciled:'Conciliado'
};
export const labelStatus = value => statusLabels[value] || 'Por verificar';
