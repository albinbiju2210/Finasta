import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { transaction } from './database/ownership';
import { requireOpenAllocation } from './closed-spending';
import { verifyPostedBalances } from './account-balances';
import { recordCommitmentPayment } from './commitment-payments';
import { allocateUnappliedPayment } from './commitment-payment-allocations';
import { logChange } from './journal';
import { isValidDateOnly } from './emi-dates';
import { allocationsMatch, generateLoanSchedule } from './loan-schedule';

type State={id:string;next_due_date:string|null;remaining_installments:number;is_active:number;configuration_json:string};
type Payment={id:string;commitment_id:string;transaction_id:string;amount_paise:number;paid_at:string;
  notes:string|null;principal_paid_paise:number;interest_paid_paise:number;due_date:string|null;installment_number:number};
type Split={installment_number:number;interest_paid_paise:number;principal_paid_paise:number};
const changed='Loan changed. Review the latest payment and allocations.';
export async function applyExcess(db:DB,id:string,installment:number,amount:number,available:number,request:string){
  return transaction(db,async tx=>{
    const row=await tx.getFirstAsync<State & {available:number}>(`SELECT f.*,
      p.unapplied_paise-coalesce((SELECT sum(amount_paise) FROM commitment_payment_allocations WHERE payment_id=p.id),0) available
      FROM financial_commitments f JOIN commitment_payments p ON f.id=p.commitment_id WHERE p.id=?`,id);
    if(!row||row.available!==available)throw Error(changed);
    const result=await allocateUnappliedPayment(tx,{paymentId:id,installmentNumber:installment,amountPaise:amount});
    await logChange(tx,'allocation',row.id,row,{...result,paymentId:id,latest:(await tx.getFirstAsync<{id:string}>(
      'SELECT id FROM commitment_payments WHERE commitment_id=? ORDER BY rowid DESC LIMIT 1',row.id))?.id},'Apply excess',request);
    return result;
  });
}

// Reverse in posting order. Never change later interest splits under a user.
export async function correctPayment(db:DB,id:string,reason:string,replacement?:{day:string;amount:number}){
  return transaction(db,async tx=>{
    const p=await tx.getFirstAsync<Payment>(`SELECT * FROM commitment_payments p WHERE id=?
      AND NOT EXISTS(SELECT 1 FROM commitment_payments n WHERE n.commitment_id=p.commitment_id AND n.rowid>p.rowid)`,id);
    if(!p?.transaction_id||!p.installment_number)throw Error('Only the latest linked EMI payment can be corrected.');
    const state=await tx.getFirstAsync<State>("SELECT * FROM financial_commitments WHERE id=? AND commitment_type='emi'",p.commitment_id);
    const entry=await tx.getFirstAsync<{account_id:string;category_id:string;amount_paise:number;occurred_at:string}>(
      `SELECT t.* FROM transactions t JOIN accounts a ON t.account_id=a.id WHERE t.id=? AND a.type!='credit'
       AND a.archived_at IS NULL AND NOT EXISTS(SELECT 1 FROM savings_contributions WHERE transaction_id=t.id)`,p.transaction_id);
    if(!state||!entry||entry.amount_paise!==p.amount_paise||(!state.is_active&&state.remaining_installments!==0))
      throw Error('Restore the original loan and liquid account. Card-funded or unlinked payments need separate review.');
    if(await tx.getFirstAsync('SELECT id FROM commitment_payment_allocations WHERE payment_id=?',id))
      throw Error('Undo allocations from this payment first.');
    const prior=await tx.getFirstAsync<{old_values_json:string;new_values_json:string}>(
      "SELECT old_values_json,new_values_json FROM change_logs WHERE entity_type='emi-state' AND entity_id=?",id);
    if(!prior)throw Error('This older payment has no verified pre-payment schedule.');
    const before:State=JSON.parse(prior.old_values_json);
    const saved=JSON.parse(prior.new_values_json);
    const config=JSON.parse(state.configuration_json);
    if(before.id!==state.id||saved.due!==state.next_due_date||saved.remaining!==state.remaining_installments||
       saved.principal!==config.loan.outstandingPrincipalPaise||saved.amount!==p.amount_paise||
       saved.allocations!==(await tx.getFirstAsync<{n:number}>(`SELECT count(*) n FROM commitment_payment_allocations a
       JOIN commitment_payments p ON p.id=a.payment_id WHERE p.commitment_id=?`,state.id))?.n)throw Error(changed);
    await requireOpenAllocation(tx,id);
    if(replacement&&!isValidDateOnly(replacement.day))throw Error('Enter a valid payment date.');
    const principal=config.loan.outstandingPrincipalPaise+p.principal_paid_paise;
    if(!Number.isSafeInteger(principal)||principal!==JSON.parse(before.configuration_json).loan.outstandingPrincipalPaise)throw Error(changed);
    config.loan.outstandingPrincipalPaise=principal;
    const rows=await tx.getAllAsync<Split>(`SELECT installment_number,principal_paid_paise,interest_paid_paise
      FROM commitment_payments WHERE commitment_id=? AND id!=?
      UNION ALL SELECT a.installment_number,a.principal_paid_paise,a.interest_paid_paise FROM commitment_payment_allocations a
      JOIN commitment_payments p ON p.id=a.payment_id WHERE p.commitment_id=?`,state.id,id,state.id);
    if(!allocationsMatch(generateLoanSchedule(config.loan),rows,principal))throw Error(changed);
    await tx.runAsync('DELETE FROM commitment_payments WHERE id=?',id);
    await tx.runAsync('DELETE FROM transactions WHERE id=?',p.transaction_id);
    await tx.runAsync(`UPDATE financial_commitments SET configuration_json=?,remaining_installments=?,next_due_date=?,
      is_active=1,updated_at=CURRENT_TIMESTAMP WHERE id=?`,JSON.stringify(config),before.remaining_installments,before.next_due_date,state.id);
    const next=replacement?await recordCommitmentPayment(tx,{commitmentId:state.id,accountId:entry.account_id,
      categoryId:entry.category_id,paymentAmountPaise:replacement.amount,paidAt:replacement.day+'T12:00:00',
      dueDate:before.next_due_date??undefined,notes:p.notes??undefined}):null;
    await verifyPostedBalances(tx);
    await logChange(tx,'emi:'+state.id,state.id,{...entry,payment:p},next?{...next,amount_paise:replacement!.amount,
      occurred_at:replacement!.day,description:'Replacement EMI'}:null,reason);
    return next;
  });
}

export function undoAllocation(db:DB,id:string,expected:string){
  return transaction(db,async tx=>{
    const event=await tx.getFirstAsync<{old_values_json:string;new_values_json:string}>(`
      SELECT j.* FROM change_logs j JOIN commitment_payment_allocations a ON a.id=json_extract(j.new_values_json,'$.allocationId')
      JOIN commitment_payments p ON p.id=a.payment_id WHERE j.entity_type='allocation' AND p.commitment_id=?
      ORDER BY a.rowid DESC LIMIT 1`,id);
    if(!event)throw Error('No reversible allocation.');
    const before:State=JSON.parse(event.old_values_json),after=JSON.parse(event.new_values_json);
    const current=await tx.getFirstAsync<State>('SELECT * FROM financial_commitments WHERE id=?',id);
    const latest=await tx.getFirstAsync<{id:string}>('SELECT id FROM commitment_payments WHERE commitment_id=? ORDER BY rowid DESC LIMIT 1',id);
    if(after.allocationId!==expected||!current||before.id!==id||latest?.id!==after.latest||after.remainingInstallments!==current.remaining_installments||
      (!current.is_active&&current.remaining_installments))throw Error(changed);
    const config=JSON.parse(current.configuration_json);
    if(config.loan.outstandingPrincipalPaise!==after.outstandingPrincipalPaise)throw Error(changed);
    await requireOpenAllocation(tx,after.paymentId);
    config.loan.outstandingPrincipalPaise+=after.principalPaidPaise;
    if(config.loan.outstandingPrincipalPaise!==JSON.parse(before.configuration_json).loan.outstandingPrincipalPaise)throw Error(changed);
    await tx.runAsync('DELETE FROM commitment_payment_allocations WHERE id=?',after.allocationId);
    await tx.runAsync(`UPDATE financial_commitments SET configuration_json=?,remaining_installments=?,next_due_date=?,
      is_active=1,updated_at=CURRENT_TIMESTAMP WHERE id=?`,JSON.stringify(config),before.remaining_installments,before.next_due_date,id);
    await logChange(tx,'emi:'+id,id,{...after,description:'Excess allocation',amount_paise:after.amountPaise},null,'Allocation undone');
  });
}
