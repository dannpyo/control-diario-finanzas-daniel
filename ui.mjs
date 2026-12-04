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
