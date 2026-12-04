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
        if (/\beko\b/.test(bank) && (!brand || brand.includes('mastercard'))) return 'eko-debit';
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

export function accountTemplateChoice(preference) {
    if (preference==='comecipar-green') return 'comecipar';
    return Object.hasOwn(accountTemplates,preference)?preference:'auto';
}

export function accountTemplate(account) {
    const choice = accountTemplateChoice(account.template);
    if (choice==='generic') return 'generic';
    if (account.type==='cash') return 'cash';
    if (choice!=='auto') return choice;
    const bank = normalized(account.bank?.trim?.() || account.name);
    return accountBanks.find(([,pattern])=>pattern.test(bank))?.[0] || 'generic';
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
    'bnf-visa':'<path class="motif-primary" d="M0 64 40 47l36 6 31-27 28 10 24-13v77H0z"/><path class="motif-light" d="M159 40c-42-4-53 13-84 16-14 1-25-7-48-3 22 2 28 11 46 12 30 1 50-17 86-13ZM26 69c27-1 34 17 61 15 29-3 44-16 72-16v12c-30 0-42 12-71 15-22 3-46-17-62-15Z"/>',
    'basa-mastercard':'<path class="motif-primary" d="m48 0 82 0-38 61-24-19zM159 13v87H49l31-22 20 9z"/><path class="motif-light" d="m121 0-22 41 24-3L144 0zM87 91l72-60v13l-49 56z"/>',
    'continental-classic':'<g class="motif-line" fill="none" stroke-width="2"><path d="M-15 104C26 43 62 95 96 54c22-27 42-34 71-23"/><path d="M-14 115c44-58 79-14 115-53 26-28 44-28 67-23"/><path d="M-18 92c43-56 80-12 110-49 24-31 50-35 75-32"/></g>',
    'continental-gold':'<path class="motif-primary" d="M160 0v100H40C112 86 68 30 160 0Z"/><g class="motif-light">' +
        [15,24,33,42,51,60,69,78].map((y,i)=>[98,108,118,128,138,148,158].slice(Math.max(0,3-i))
            .map(x=>`<circle cx="${x}" cy="${y}" r="1.25"/>`).join('')).join('')+'</g>',
    'itau-debit':'<path class="motif-primary" d="m120 0 39 18v37l-39-18-35 16V17zM103 57l35-17 21 11v34l-21-10-35 17Z"/><path class="motif-light" d="m159 66-42 22 23 12h19z"/>',
    'eko-debit':'<path fill="#1554b0" d="M127 0h33v40l-33-15Z"/><circle fill="#f2c343" cx="149" cy="47" r="16"/><path fill="#e95055" d="m143 62 17 11v27h-17l-20-21z"/><path fill="#194993" d="m0 91 42 9H0z"/>',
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

export function walletFace(card, {esc, method='credit', action, detail, accessibleName}) {
    const template=cardTemplate(card,method), last=lastDigits(card);
    const art=safeCardArt(card.artwork);
    const custom=Object.hasOwn(colors,card.color);
    const body=`${motif(template)}${art?`<img class="wallet-art" alt="" src="${esc(art)}">`:''}
        <span class="wallet-bank">${esc(card.bank || 'Tarjeta')}</span>
        <span class="wallet-type">${method==='debit'?'Débito':'Crédito'}</span>
        <span class="wallet-symbols">${chip}</span>
        <span class="wallet-alias"><strong>${esc(card.name)}</strong>${detail||template==='basa-mastercard'?`<small>${esc(detail||'Classic')}</small>`:''}</span>
        <span class="wallet-footer"><span class="wallet-suffix">${last?'•••• '+last:''}</span>${brandMark(card,template,esc)}</span>`;
    const css=`wallet-face wallet-${template} tone-${tone(card.color)}${custom?' wallet-custom-color':''}${art?' wallet-has-art':''}`;
    return action?`<button class="${css}" data-act="${action}" data-id="${esc(card.id)}" aria-label="${esc(accessibleName)}">${body}</button>`
        :`<div class="${css}">${body}</div>`;
}

const accountMotifs = {
    bnf:'account-bnf', itau:'itau-debit', continental:'continental-classic', eko:'eko-debit',
    comecipar:'comecipar'
};

export function accountFace(account, {esc, M, name, amount, label, reconciliation, updated, clickable=false}) {
    const template = accountTemplate(account);
    const come = template==='comecipar';
    const bank = come?'Comecipar':account.bank?.trim?.() || (template==='generic'?'Cuenta':accountTemplates[template]);
    const infonet = come && account.network!==null
        && [account.network,account.processor,account.paymentNetwork].some(x=>normalized(x).includes('infonet'));
    const art = safeCardArt(account.artwork);
    const custom = Object.hasOwn(colors,account.color) && (account.colorMode==='custom' || template==='generic');
    const brandIcon = Object.hasOwn(iconNames,account.icon)?account.icon:template==='cash'?'wallet':'bank';
    const body = `${motif(accountMotifs[template])}${art?`<img class="wallet-art" alt="" src="${esc(art)}">`:''}
        <span class="account-brand">${icon(brandIcon)} <span>${esc(bank)}</span></span>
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
