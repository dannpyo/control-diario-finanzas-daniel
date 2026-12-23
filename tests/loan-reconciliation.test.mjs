import assert from 'node:assert/strict';
import test from 'node:test';
import * as E from '../engine.mjs';
import {migrate} from '../planning.mjs';

const start='2026-01-01', creditDate='2026-01-20';
const salaryId='income:mspbs-vinculo-1:2026-01';

function book(){
    const s=E.empty();
    s.metadata.cutoffDate=start;
    s.accounts=[{id:'bank',name:'Cuenta ficticia',openingBalance:100000}];
    s.incomes.fixed=[
        {id:'ips',name:'IPS',payouts:[{day:5,amount:11000},{day:25,amount:11500}]},
        ...[85000,52000,46000].map((amount,i)=>({id:'mspbs-'+(i+1),name:'MSPBS vínculo '+(i+1),accountId:'bank',
            payouts:[{day:20+i,amount}]}))
    ];
    s.incomes.variableRecurring={targetEstimate:15000};
    s.loans=[
        {id:'bnf-a',name:'BNF · préstamo ficticio A',collectionMode:'salary_withheld_at_credit',salaryIncomeInstitution:'MSPBS',
            paymentSchedule:[{id:'fee-a',dueDate:'2026-01-23',expectedDebitDate:'2026-01-24',amount:30000,principal:24000,interest:6000}]},
        {id:'bnf-b',name:'BNF · préstamo ficticio B',
            paymentSchedule:[{id:'fee-b',dueDate:'2026-01-26',amount:20000}]}
    ];
    s.obligations=[{id:'fee-a',loanId:'bnf-a',name:'Cuota A ficticia',essential:false,amount:30000,dueDate:'2026-01-23',expectedDebitDate:'2026-01-24'}];
    return s;
}
const beforeDeductions={incomeId:salaryId,accountId:'bank',date:creditDate};
const deductions=[{obligationId:'fee-a',amount:30000},{obligationId:'fee-b',amount:20000}];

test('los seis ingresos y las cuotas independientes se proyectan una vez cada uno',()=>{
    const s=book(), next=migrate(s);
    assert.deepEqual(next.loans,s.loans);
    assert.deepEqual(next.obligations,s.obligations);
    assert.deepEqual(E.incomes(next,start,'2026-01-31').map(i=>i.amount),[11000,85000,52000,46000,11500,15000]);
    const flow=E.forecast(next,start,31);
    assert.equal(flow.find(d=>d.date===creditDate).plus,85000);
    assert.equal(flow.find(d=>d.date===creditDate).bankOut,0);
    assert.equal(flow.find(d=>d.date==='2026-01-24').bankOut,30000);
    assert.equal(flow.find(d=>d.date==='2026-01-26').bankOut,20000);
    assert.equal(flow.reduce((sum,d)=>sum+d.bankOut,0),50000);
    assert.equal(E.forecast(next,start,31,{includeExpected:false}).reduce((sum,d)=>sum+d.bankOut,0),50000);
});

test('un pago manual reduce solo la cuota seleccionada y lo pendiente se proyecta',()=>{
    const s=book();
    E.addMovement(s,{type:'expense',date:'2026-01-12',amount:12000,accountId:'bank',obligationId:'fee-a'});
    assert.equal(E.balance(s),88000);
    assert.equal(E.paid(s,'fee-a'),12000);
    assert.equal(E.paid(s,'fee-b'),0);
    assert.equal(E.forecast(s,'2026-01-13',22).reduce((sum,d)=>sum+d.bankOut,0),38000);
    E.addMovement(s,{type:'expense',date:'2026-01-13',amount:18000,accountId:'bank',obligationId:'fee-a'});
    assert.throws(()=>E.addMovement(s,{type:'expense',date:'2026-01-13',amount:18000,accountId:'bank',obligationId:'fee-a'}),/pendiente/);
    assert.equal(E.forecast(s,'2026-01-13',22).reduce((sum,d)=>sum+d.bankOut,0),20000);
});

test('un depósito neto nuevo confirma cuotas de ambos préstamos sin repetir descuentos',()=>{
    const s=book();
    const next=E.recordSalary(s,{...beforeDeductions,amount:35000,amountMode:'net'},deductions);
    assert.equal(E.balance(next),135000);
    assert.equal(E.incomes(next,creditDate,'2026-01-31',{includeSettled:true}).find(i=>i.id===salaryId).collected,85000);
    assert.equal(E.paid(next,'fee-a'),30000);
    assert.equal(E.paid(next,'fee-b'),20000);
    assert.equal(E.forecast(next,creditDate,15).reduce((sum,d)=>sum+d.bankOut,0),0);
    assert.throws(()=>E.recordSalary(next,{...beforeDeductions,amount:35000},deductions),/ya registrado/);
    assert.equal(s.transactions.length,0);
});

test('conciliar un depósito neto registrado conserva la cuenta y el ID original',()=>{
    const s=book();
    E.addMovement(s,{...beforeDeductions,id:'acreditacion-ficticia',type:'income',amount:35000});
    const next=E.recordSalary(s,{incomeId:salaryId,existingMovementId:'acreditacion-ficticia'},deductions);
    assert.equal(E.accountBalance(next,'bank'),E.accountBalance(s,'bank'));
    assert.equal(next.transactions.filter(t=>t.type==='income').length,1);
    assert.equal(next.transactions[0].id,'acreditacion-ficticia');
    assert.equal(next.transactions[0].salaryReconciliation.amount,35000);
    assert.equal(next.transactions[0].amount,85000);
    assert.deepEqual(next.transactions.slice(1).map(t=>t.obligationId),['fee-a','fee-b']);
    assert.equal(E.forecast(next,creditDate,15).reduce((sum,d)=>sum+d.bankOut,0),0);
    assert.throws(()=>E.recordSalary(next,{existingMovementId:'acreditacion-ficticia'},deductions),/sin conciliar/);
    assert.equal(E.balance(migrate(next)),E.balance(next));
});
