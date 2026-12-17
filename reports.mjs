import * as E from './engine.mjs';
import {debtPlan,milestoneProgress} from './planning.mjs';

const fmt=n=>new Intl.NumberFormat('es-PY').format(n)+' PYG';
const row=(label,value)=>label+'  ·  '+value;
const clean=text=>String(text).replace(/[\u0000-\u001f\u007f]/g,' ').slice(0,150);

export function reportSections(s,{from,to,kind='executive',loanId='',alias='Préstamo seleccionado'},asOf){
    if(!from||!to||from>to||to>asOf)throw Error('Revisá el periodo del informe');
    const personal=kind==='personal';
    const hidden=new Set();
    for(const g of s.goals){
        // Treat the entire goal as sensitive if even one installment is private.
        if(g.private||g.paymentPlan?.some(m=>m.private)){
            for(const id of [g.id,g.obligationId,...(g.paymentPlan||[]).map(m=>m.id)].filter(Boolean))hidden.add(id);
        }
    }
    const visible=t=>personal||![t.id,t.goalId,t.milestoneId,t.obligationId,t.parentObligationId,t.goalObligationId,t.budgetId,t.targetId].some(id=>hidden.has(id))&&!t.private;
    for(const r of s.reserves)if(r.private)hidden.add(r.targetId);
    const tx=s.transactions.filter(t=>visible(t)&&!t.historical&&!t.voided&&!t.adjustment&&!t.reconciliationOnly&&t.date>=from&&t.date<=to);
    const realIncome=tx.filter(t=>t.type==='income'&&t.affectsBalance!==false).reduce((n,t)=>n+t.amount,0);
    const expense=tx.filter(t=>t.type==='expense'&&t.cardAction!=='payment'&&(t.affectsBalance!==false||t.cardAction==='purchase'));
    const total=expense.reduce((n,t)=>n+t.amount,0);
    const sections=[['Actividad del periodo',[row('Ingresos registrados incluidos',fmt(realIncome)),row('Gastos registrados incluidos',fmt(total)),
        'Desde '+from+' hasta '+to,from<s.metadata.cutoffDate?'Historia disponible desde el corte '+s.metadata.cutoffDate:'Corte contable '+s.metadata.cutoffDate]]];
    const categories=new Map();
    const known=new Set(['Alimentación','Transporte','Salud','Combustible','Ocio','Suscripciones','Viajes','Limpieza','Otros']);
    for(const t of expense){const key=personal?clean(t.category||'Otros'):known.has(t.category)?t.category:'Otros';categories.set(key,(categories.get(key)||0)+t.amount);}
    sections.push(['Gastos por categoría',[...categories].map(([k,v])=>row(k,fmt(v)))]);
    if(personal||!hidden.size&&!s.transactions.some(t=>t.private)&&s.planning?.sharePrivacy?.hideLiquidity!==true){
        const v=E.overview(s,asOf);
        sections.push(['Liquidez al '+asOf,[row('Saldo en cuentas',fmt(v.balance)),row('Disponible después de compromisos',fmt(v.raw)),
            row('Reservas adicionales',fmt(v.virtual)),row('Respaldo de compras',fmt(v.cardReserve)),row('Presupuestos protegidos',fmt(v.budgetReserve))]]);
    }
    const priorDate=E.addDays(from,-1), priorStart=priorDate.slice(0,7)+'-01';
    if(kind!=='executive'&&priorStart>=s.metadata.cutoffDate){
        const prior=s.transactions.filter(t=>visible(t)&&!t.historical&&!t.voided&&!t.adjustment&&!t.reconciliationOnly&&t.date>=priorStart&&t.date<=priorDate
            &&t.type==='expense'&&t.cardAction!=='payment'&&(t.affectsBalance!==false||t.cardAction==='purchase'));
        sections.push(['Comparativo previo',[row('Gastos incluidos de '+priorDate.slice(0,7),fmt(prior.reduce((sum,t)=>sum+t.amount,0)))]]);
    }
    const loans=s.loans.filter(l=>l.id===loanId&&visible(l));
    sections.push(['Obligaciones seleccionadas',loans.map(l=>row(clean(alias),l.outstandingPrincipal==null?'Principal pendiente de confirmar':fmt(l.outstandingPrincipal)))]);
    if(personal){
        const expected=E.incomes(s,from,to,{includeSettled:true}).reduce((sum,i)=>sum+i.amount,0);
        sections[0][1].push(row('Ingresos previstos para el periodo',fmt(expected)));
        sections.push(['Compromisos y reservas actuales',[...E.obligations(s,E.addDays(asOf,90)).filter(o=>o.dueDate).map(o=>
            row(clean(o.name),fmt(o.remaining)+' · '+o.dueDate)),...s.reserves.filter(r=>!r.released).map(r=>row(clean(r.name||'Reserva'),fmt(E.effectiveReserve(s,r))))]]);
        const simulation=debtPlan(s,asOf,'avalanche',0);
        sections.push(['Plan de reducción estimado',[simulation.warning||'Mes de cancelación simulado '+simulation.end,...E.cardAlerts(s,asOf).map(clean)]]);
        sections.push(['Tarjetas y presupuestos al '+asOf,[...s.cards.map(c=>row(clean(c.name),fmt(E.cardLedger(s,c).debt))),
            ...E.budgetView(s,asOf).map(b=>row(clean(b.name),fmt(E.budgetLeft(s,b))))]]);
        sections.push(['Objetivos personales',s.goals.map(g=>row(clean(g.name),'Pagado '+fmt(milestoneProgress(s,g).paid)+' / reservado '+fmt(milestoneProgress(s,g).reserved)))]);
        sections.push(['Ingresos previstos pendientes',E.incomes(s,from,to).map(i=>row(clean(i.name),fmt(i.remaining)))]);
    }
    return sections.map(([title,rows])=>[title,rows.length?rows:['Sin registros seleccionados en el periodo.']]);
}

// A4, standard PDF fonts and WinAnsi. All objects/offsets are ASCII; text uses hex strings.
export function createPDF(sections,title){
    const glyphs={'—':151,'–':150,'•':149,'−':45};
    const hex=s=>[...String(s)].map(ch=>(glyphs[ch]??(ch.charCodeAt(0)<=255?ch.charCodeAt(0):63)).toString(16).padStart(2,'0')).join('');
    const pages=[[]];let y=754;
    function line(text,size=11,heading=false){
        if(y<68){pages.push([]);y=754;}
        pages.at(-1).push('BT /F '+size+' Tf '+(heading?'0.03 0.34 0.25':'0.12 0.16 0.15')+' rg 48 '+y+' Td <'+hex(text)+'> Tj ET');
        y-=heading?28:18;
    }
    line(title,20,true);
    for(const [heading,rows] of sections){
        if(y<114){pages.push([]);y=754;}
        line(heading,14,true);
        for(const r of rows)for(const part of String(r).match(/.{1,76}(?:\s|$)|.{1,76}/gu)||[''])line(part);
        y-=12;
    }
    const obj=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
    const ids=[];
    for(const [i,lines] of pages.entries()){
        const id=obj.length+1;ids.push(id+' 0 R');
        const stream=lines.join('\n')+'\nBT /F 9 Tf 48 38 Td (Control Diario Finanzas    '+(i+1)+' / '+pages.length+') Tj ET\n';
        obj.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F 3 0 R >> >> /Contents '+(id+1)+' 0 R >>',
            '<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
    }
    obj[1]='<< /Type /Pages /Count '+pages.length+' /Kids ['+ids.join(' ')+'] >>';
    let out='%PDF-1.4\n';const offsets=[0];
    obj.forEach((o,i)=>{offsets.push(out.length);out+=(i+1)+' 0 obj\n'+o+'\nendobj\n';});
    const start=out.length;
    return out+'xref\n0 '+offsets.length+'\n0000000000 65535 f\r\n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n\r\n').join('')
        +'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF';
}
export function reportUI({state,day,card,btn,open,select,fld,esc,download,render}){
    let options,report;
    const title=()=>({executive:'Informe ejecutivo',personal:'Informe personal',close:'Cierre mensual'}[options?.kind]||'Informe ejecutivo');
    const summary=()=>report.map(([h,lines])=>[h,...lines].join('\n')).join('\n\n');
    function view(){
        return card('Informes locales',btn('Preparar informe','report-config')+(report?
            '<div class="actions">'+btn('Descargar PDF A4','report-pdf')+btn('Imprimir','report-print')+btn('Resumen de texto','report-text')
            +(navigator.canShare?btn('Compartir PDF','report-share'):'')+'</div><article id="report-preview"><h2>'+title()+'</h2>'
            +report.map(([h,lines])=>'<section><h3>'+esc(h)+'</h3>'+lines.map(l=>'<p>'+esc(l)+'</p>').join('')+'</section>').join('')+'</article>':''));
    }
    async function action(a){
        if(a==='report-config'){
            const d=day();
            open('Preparar informe',select('kind','Informe',[['executive','Ejecutivo para compartir'],['personal','Completo personal (incluye privados)'],['close','Cierre mensual']])
                +select('period','Periodo',[['month','Mes actual'],['previous','Mes anterior'],['3','Tres meses'],['6','Seis meses'],['12','Doce meses'],['custom','Personalizado']])
                +fld('from','Desde','date',d.slice(0,7)+'-01')+fld('to','Hasta','date',d)
                +select('loan','Obligaciones seleccionadas',[['','Ninguna'],...state().loans.map(l=>[l.id,l.name])])+fld('alias','Alias para el informe','text','Préstamo seleccionado'),async f=>{
                    let from=d.slice(0,7)+'-01',to=d;
                    if(f.period==='custom'){from=f.from;to=f.to;}
                    else if(f.period==='previous'){to=E.addDays(from,-1);from=to.slice(0,7)+'-01';}
                    else for(let n=1;n<Number(f.period);n++)from=E.addDays(from,-1).slice(0,7)+'-01';
                    options={from,to,kind:f.kind,loanId:f.loan,alias:f.alias};report=reportSections(state(),options,d);render();return true;
                });return;
        }
        if(!report)return;
        if(a==='report-text')download(summary(),'resumen.txt','text/plain');
        if(a==='report-print')window.print();
        const file=new File([createPDF(report,title())],'informe.pdf',{type:'application/pdf'});
        if(a==='report-pdf')download(file,file.name,file.type);
        if(a==='report-share'){if(!navigator.canShare?.({files:[file]}))throw Error('Usá Descargar PDF en este dispositivo');await navigator.share({files:[file]});}
    }
    return {view,action};
}
