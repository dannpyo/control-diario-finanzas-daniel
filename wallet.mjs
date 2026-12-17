import {colors, icon, iconNames, tone} from './ui.mjs';

export const cardTemplates = {
    auto:'Según banco y marca',
    generic:'Genérica',
    'bnf-visa':'BNF Visa Clásica',
    'basa-mastercard':'Basa Mastercard',
    'continental-classic':'Continental Mastercard Clásica',
    'continental-gold':'Continental Visa Oro',
    'itau-debit':'Itaú Mastercard Débito',
    'eko-debit':'Eko Mastercard Débito'
};

const normalized = value => String(value??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
export const lastDigits = card => /^\d{4}$/.test(String(card.last4??card.lastFour??'')) ? String(card.last4??card.lastFour) : '';
export const cardTemplatesFor = method => Object.entries(cardTemplates).filter(([key]) =>
    key==='auto' || key==='generic' || key.endsWith('-debit')===(method==='debit'));

export function cardTemplate(card, method) {
    const allowed = cardTemplatesFor(method).map(([key])=>key);
    if (card.template && card.template!=='auto' && allowed.includes(card.template)) return card.template;
    const bank = normalized(card.bank);
    const brand = normalized(card.brand);
    const product = normalized(card.productCategory || card.level || card.product);
    if (method==='debit') {
        if (/\bitau\b/.test(bank) && (!brand || brand.includes('mastercard'))) return 'itau-debit';
        if (accountBank(card)==='eko' && (!brand || brand.includes('mastercard'))) return 'eko-debit';
    } else {
        if (/\bbnf\b|banco nacional de fomento/.test(bank) && (!brand || brand.includes('visa'))) return 'bnf-visa';
        if (/\bbasa\b/.test(bank) && (!brand || brand.includes('mastercard'))) return 'basa-mastercard';
        if (/\bcontinental\b/.test(bank) && brand.includes('visa') && /oro|gold/.test(product)) return 'continental-gold';
        if (/\bcontinental\b/.test(bank) && (!brand || brand.includes('mastercard'))) return 'continental-classic';
    }
    return 'generic';
}

export const accountTemplates = {
    auto:'Según banco o tipo',
    bnf:'BNF',
    itau:'Itaú',
    comecipar:'Comecipar · azul institucional',
    continental:'Continental',
    eko:'Eko',
    cash:'Efectivo',
    generic:'Genérica'
};

const accountBanks = [
    ['bnf',/\bbnf\b|banco nacional de fomento/],['itau',/\bitau\b/],
    ['comecipar',/\bcomecipar\b/],['continental',/\bcontinental\b/],['eko',/\beko\b/]
];

function accountBank(account) {
    const bank = normalized(account.bank?.trim?.());
    const inferred = accountBanks.find(([,pattern])=>pattern.test(bank||normalized(account.name)))?.[0];
    if (inferred) return inferred;
    const names = normalized([account.name,account.alias,account.productCategory,account.level,account.product].join(' '));
    if ((!bank || /\bfamiliar\b/.test(bank)) && /\beko\b/.test(names)) return 'eko';
    return null;
}

export function accountsForPanel(accounts) {
    const ranks = new Map(accountBanks.map(([key],index)=>[key,index]));
    const entries = accounts.map(account=>{
        const bank = accountBank(account);
        const name = normalized(account.name);
        const group = account.type==='cash' || /^efectivo(?:\s|$)/.test(name) ? 1
            : !bank && (account.type==='other' || /^otras? cuentas?(?:\s|$)/.test(name)) ? 2 : 0;
        const order = Number.isSafeInteger(account.displayOrder) && account.displayOrder>=0 ? account.displayOrder : Infinity;
        return {account,group,order,rank:ranks.get(bank)??ranks.size};
    });
    return entries.sort((a,b)=>a.group-b.group || a.order-b.order || a.rank-b.rank).map(e=>e.account);
}

export function accountTemplateChoice(preference) {
    if (preference==='comecipar-green') return 'comecipar';
    return Object.hasOwn(accountTemplates,preference)?preference:'auto';
}

export function accountTemplate(account) {
    const choice = accountTemplateChoice(account.template);
    if (choice==='generic') return 'generic';
    if (account.type==='cash') return 'cash';
    if (choice!=='auto') return choice;
    return accountBank(account) || 'generic';
}

export function debitActivity(transactions, id) {
    const purchases = transactions.filter(t=>t.debitCardId===id && t.type==='expense' && (t.affectsBalance!==false||t.historical));
    const purchaseIds = new Set(purchases.map(t=>t.id));
    const refunds = transactions.filter(t=>t.promoAction==='refund' && purchaseIds.has(t.purchaseId));
    return {purchases,refunds};
}

export function debitProfile(current, fields, accounts) {
    const account = accounts.find(a=>a.id===fields.accountId);
    if (!account || account.type==='cash' || (account.archived && current?.accountId!==account.id)) {
        throw Error('Elegí una cuenta bancaria o de ahorro para vincular la tarjeta');
    }
    return {...current,...fields,accountId:account.id};
}

export function cardText(value) {
    const input = String(value ?? '').trim();
    if (/(?:\d[ -]*){12}/.test(input)) throw Error('Guardá como máximo los últimos cuatro dígitos en su campo');
    return input;
}

export function safeCardArt(value) {
    return typeof value==='string' && value.length<=180_000
        && /^data:image\/jpeg;base64,[a-z0-9+/]+={0,2}$/i.test(value) ? value : '';
}

export async function readCardArt(file, previous, remove) {
    if (!file?.size) return remove ? null : safeCardArt(previous)||null;
    if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size>4_000_000) {
        throw Error('Elegí una ilustración JPG, PNG o WebP de hasta 4 MB');
    }
    const image = await createImageBitmap(file);
    try {
        const scale=Math.min(1,640/Math.max(image.width,image.height));
        const canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.round(image.width*scale));
        canvas.height=Math.max(1,Math.round(image.height*scale));
        const ctx=canvas.getContext('2d');
        ctx.fillStyle='#1d2c42';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(image,0,0,canvas.width,canvas.height);
        const encoded=safeCardArt(canvas.toDataURL('image/jpeg',.78));
        if(!encoded)throw Error('La ilustración ocupa demasiado espacio');
        return encoded;
    } finally {
        image.close();
    }
}

const designs = {
    'bnf-visa':'<g class="motif-line" fill="none" stroke-width="1.1"><path d="M63 105C88 80 97 68 88 49S80 16 108-4m-36 109c26-25 33-38 25-56s-8-30 18-53m-35 109c26-25 33-38 26-56s-8-29 17-54m-36 110c25-25 33-41 27-57s-5-32 19-55m-36 112c25-25 33-40 27-57s-1-32 20-54m-36 111c25-25 33-40 29-57s1-30 20-53m-37 110c25-23 34-40 31-57s3-31 19-49"/></g><path class="motif-primary" d="M152 0h7v100h-51c33-30 37-51 36-67 0-15 4-24 8-33Z"/>',
    'basa-mastercard':'<g class="motif-line" fill="none"><path stroke-width="2.3" d="M98 36h20a21 21 0 1 1 0 42H98z"/><path stroke-width="1.2" d="M87 30h20a21 21 0 1 1 0 42H87zm21 14h20a21 21 0 1 1 0 42h-20z"/></g>',
    'continental-classic':'<g class="motif-line" fill="none" stroke-width=".9"><path d="M56-8C102 20 101 73 56 107M61-8c43 30 43 82 1 115m5-115c41 30 41 83 2 115m4-115c38 32 38 81 2 115M135-8c-45 29-44 81-1 115m-5-115c-41 29-41 81 1 115m-7-115c-40 30-39 82 1 115m-8-115c-35 31-34 82 3 115"/></g>',
    'continental-gold':'<path class="motif-primary" d="M160 0v100H40C112 86 68 30 160 0Z"/><g class="motif-light">' +
        [15,24,33,42,51,60,69,78].map((y,i)=>[98,108,118,128,138,148,158].slice(Math.max(0,3-i))
            .map(x=>`<circle cx="${x}" cy="${y}" r="1.25"/>`).join('')).join('')+'</g>',
    'itau-debit':'<g class="motif-line" fill="none" stroke-width="2"><rect x="91" y="-1" width="34" height="34" rx="8" transform="rotate(18 108 16)"/><rect x="133" y="3" width="34" height="34" rx="8" transform="rotate(-14 150 19)"/><rect x="108" y="39" width="34" height="34" rx="8" transform="rotate(12 125 56)"/><rect x="64" y="91" width="34" height="34" rx="8" transform="rotate(-18 82 100)"/><rect x="129" y="81" width="34" height="34" rx="8" transform="rotate(-14 145 97)"/></g>',
    'eko-debit':'<g transform="translate(67 0)"><path fill="#ffd64a" d="M0 0h86L49 34z"/><path fill="#ef384c" d="M0 0l49 34L2 78 0 76z"/><path fill="#243fc0" d="M0 78l40-40q8-8 16 0l32 31q8 8 0 16l-15 15H0z"/><rect x="39" y="38" width="23" height="23" rx="4" fill="#55bedf" transform="rotate(45 50.5 49.5)"/></g>',
    'account-bnf':'<g class="motif-line" fill="none" stroke-width="1.1"><path d="M85 105C79 64 146 58 137-4M98 105c-7-30 58-42 56-110M113 105c-4-18 34-36 47-56"/><circle cx="129" cy="42" r="3"/><circle cx="141" cy="61" r="2"/></g>',
    comecipar:'<g class="motif-line" fill="none" stroke-width=".7"><path d="M159 17h-21l-12 12h-19l-13 13H78M159 27h-17l-16 17h-17L97 55H77M159 41h-15l-15 16h-13l-12 13H84m75-17h-9l-25 26h-22L90 93H63M159 70h-11l-17 17h-17l-14 13M79 55H58L45 68H18L6 81H0M61 76H46L28 95H0M131 4h-17l-11 11H84m59-9-19 14h-14"/><circle cx="78" cy="42" r="2"/><circle cx="84" cy="70" r="2"/><circle cx="63" cy="93" r="2"/><circle cx="61" cy="76" r="2"/><circle cx="84" cy="15" r="2"/></g>'
};
const motif = key => designs[key] ? `<svg class="wallet-motif" aria-hidden="true" viewBox="0 0 159 100" preserveAspectRatio="none">${designs[key]}</svg>` : '';
const chip = '<svg class="wallet-chip" aria-hidden="true" viewBox="0 0 36 28"><rect x="1" y="1" width="34" height="26" rx="5" fill="#f1c879" stroke="#8a6128"/><path d="M2 9h9l4 4v13m20-17h-9l-4 4v13M2 18h9l4-4m20 4h-9l-4-4M15 2v7m7-7v7" fill="none" stroke="#947042"/></svg>';
const contactless = '<svg aria-hidden="true" viewBox="0 0 22 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 9q3 3 0 6m4-9q5 6 0 12m4-15q8 9 0 18m4-20q10 11 0 22"/></svg>';
function brandMark(card, template, esc) {
    const brand = normalized(card.brand);
    if (brand.includes('mastercard') || !brand && ['basa-mastercard','continental-classic','itau-debit','eko-debit'].includes(template)) {
        return '<svg class="wallet-network" role="img" aria-label="Mastercard" viewBox="0 0 48 30"><circle cx="17" cy="15" r="13" fill="#eb2434"/><circle cx="31" cy="15" r="13" fill="#f5a520"/><path d="M24 4.1a13 13 0 0 1 0 21.8 13 13 0 0 1 0-21.8" fill="#f16c27"/></svg>';
    }
    if (brand.includes('visa') || !brand && ['bnf-visa','continental-gold'].includes(template)) {
        return '<span class="wallet-visa" aria-label="Visa">VISA</span>';
    }
    return card.brand ? `<span class="wallet-label">${esc(card.brand)}</span>` : icon('card');
}

export function walletFace(card, {esc, method='credit', action, detail, figures, accessibleName}) {
    const template=cardTemplate(card,method), last=lastDigits(card);
    const art=safeCardArt(card.artwork);
    const custom=Object.hasOwn(colors,card.color);
    const bank = template==='eko-debit' && !/\beko\b/.test(normalized(card.bank))
        ? `Eko · ${card.bank || 'Débito'}` : card.bank || 'Tarjeta';
    const type = method==='debit'?'Débito':'Crédito';
    const body=`${motif(template)}${art?`<img class="wallet-art" alt="" src="${esc(art)}">`:''}
        <span class="wallet-bank">${esc(bank)}</span>
        <span class="wallet-type">${type}</span>
        <span class="wallet-symbols">${chip}</span>
        <span class="wallet-alias"><strong>${esc(card.name)}</strong>${detail||template==='basa-mastercard'?`<small>${esc(detail||'Classic')}</small>`:''}</span>
        ${figures?.length?`<span class="wallet-figures">${figures.map(([label,value])=>`<span>
            <small>${esc(label)}</small><b class="num">${esc(value)}</b></span>`).join('')}</span>`:''}
        <span class="wallet-footer"><span class="wallet-suffix">${last?'•••• '+last:''}</span>${brandMark(card,template,esc)}</span>`;
    const css=`wallet-face wallet-${method} wallet-${template} tone-${tone(card.color)}${custom?' wallet-custom-color':''}${art?' wallet-has-art':''}`;
    return action?`<button class="${css}" data-act="${action}" data-id="${esc(card.id)}" aria-label="${esc(accessibleName)}">${body}</button>`
        :`<div class="${css}">${body}</div>`;
}

const accountMotifs = {
    bnf:'account-bnf', itau:'itau-debit', continental:'continental-classic', eko:'eko-debit',
    comecipar:'comecipar'
};

export function accountFace(account, {esc, M, name, amount, label, reconciliation, updated, clickable=false, compact=false}) {
    const template = accountTemplate(account);
    const come = template==='comecipar';
    const issuer = account.bank?.trim?.();
    const bank = come?'Comecipar':template==='eko'&&!/\beko\b/.test(normalized(issuer))
        ? `Eko${issuer?' · '+issuer:''}` : issuer || (template==='generic'?'Cuenta':accountTemplates[template]);
    const infonet = come && account.network!==null
        && [account.network,account.processor,account.paymentNetwork].some(x=>normalized(x).includes('infonet'));
    const art = safeCardArt(account.artwork);
    const custom = Object.hasOwn(colors,account.color) && (account.colorMode==='custom' || template==='generic');
    const brandIcon = Object.hasOwn(iconNames,account.icon)?account.icon:template==='cash'?'wallet':'bank';
    const body = `${motif(accountMotifs[template])}${art?`<img class="wallet-art" alt="" src="${esc(art)}">`:''}
        <span class="account-brand">${icon(brandIcon)}${compact?'':` <span>${esc(bank)}</span>`}</span>
        <span class="account-type">${esc(label)}</span>
        <span class="account-alias">${esc(name)}${account.favorite?` <span class="account-star" aria-label="Favorita">★</span>`:''}</span>
        <strong class="num account-balance">${M(amount)}</strong>
        ${come?`<span class="account-symbols" aria-hidden="true">${chip}${contactless}</span>`:''}
        <span class="account-caption">${esc(reconciliation)}${infonet?' · Infonet':''}</span>
        <span class="account-caption">Actualizada ${esc(updated||'sin fecha')}</span>`;
    const css = `account-face account-skin-${template} tone-${tone(account.color)}${come?' wallet-comecipar':''}${custom?' account-custom-color':''}${art?' account-has-art':''}`;
    return clickable?`<button class="${css}" data-act="account-detail" data-id="${esc(account.id)}">${body}</button>`
        :`<div class="${css}">${body}</div>`;
}

export function assertUnusedCard(book, card, method) {
    const {id}=card;
    const links=[
        ...book.transactions, ...book.obligations, ...book.subscriptions, ...(book.promotions||[]), ...book.reserves
    ];
    const related=links.some(item=>item.cardId===id||item.debitCardId===id||item.obligationId===id
        ||item.minimumOf===id||item.targetId===id||String(item.targetId??'').startsWith(`card-cycle:${id}:`));
    if(related || (method==='credit' && (card.currentDebt!==0 || card.statements?.length
        || card.pendingUnrecordedAmount || book.obligations.some(o=>o.id===id)))) {
        throw Error('El instrumento tiene datos contables o saldo sin confirmar. Conservá su historial y creá otro instrumento para el nuevo tipo.');
    }
}
