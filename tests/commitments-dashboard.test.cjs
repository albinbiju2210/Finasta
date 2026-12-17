const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');
require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
};

const { initializeDatabase } = require('../src/core/database/index.ts');
const { getDashboardHighlights, getMonthlyFinanceOverview, getLoanAnalyticsSummary } = require('../src/core/financial-analytics.ts');
const { createBudget } = require('../src/core/budget-workflows.ts');
const { loadActivity, removeEntry, saveEntry } = require('../src/components/transaction-model.ts');

async function fixture(t) {
  const con = new DatabaseSync(':memory:');
  t.after(() => con.close());
  const db = {
    execAsync: async sql => con.exec(sql),
    runAsync: async (sql, ...args) => con.prepare(sql).run(...args),
    getAllAsync: async (sql, ...args) => con.prepare(sql).all(...args),
    getFirstAsync: async (sql, ...args) => con.prepare(sql).get(...args) ?? null,
    async withTransactionAsync(fn) {
      con.exec('BEGIN');
      try { await fn(); con.exec('COMMIT'); }
      catch (error) { con.exec('ROLLBACK'); throw error; }
    },
  };
  await initializeDatabase(db);
  con.exec("INSERT INTO accounts(id,name,type) VALUES ('a','A','cash'),('b','B','bank'),('c','C','credit')");
  return db;
}

const { prepare, createCommitment, editCommitment, toggleArchive, dashboard, details, paymentOptions,
  reviewPayment } = require('../src/components/commitment-model.ts');
const { allocateUnappliedPayment } = require('../src/core/commitment-payment-allocations.ts');
const { getAccountBalances } = require('../src/core/account-balances.ts');
const { generateLoanSchedule } = require('../src/core/loan-schedule.ts');

const terms = {
  name: 'Vehicle', provider: 'Demo', notes: 'Sample', kind: 'emi', frequency: 'monthly',
  start: '2090-01-01', due: '2090-01-31', end: '', tracked: true, amount: '510',
  principal: '1000', months: '2', rate: '12', method: 'flat',
};
const payment = { amount: '510', date: '2090-01-31', accountId: 'a', categoryId: 'cat_food',
  override: '', notes: 'Test' };
const today = '2090-01-10';
const home = db => getDashboardHighlights(db, today, '2090-02-09');
const count = async (db, table) => (await db.getFirstAsync('SELECT COUNT(*) AS n FROM ' + table)).n;

test('empty and dated dashboard separates overdue, today, 30-day window and reminders', async t => {
  const db = await fixture(t);
  const empty = await dashboard(db, today);
  assert.equal(empty.monthly, 0);
  assert.equal(empty.rows.length, 0);
  for (const due of ['2090-01-09', today, '2090-02-09', '2090-02-10', '']) {
    await createCommitment(db, { ...terms, name: 'Rent ' + due, kind: 'rent', due });
  }
  const id = await createCommitment(db, terms);
  const data = await dashboard(db, today);
  assert.equal(data.monthly, 51000);
  assert.equal(data.active.length, 6);
  assert.equal(data.completed.length, 0);
  assert.equal(data.overdue.length, 1);
  assert.equal(data.upcoming[0].status, 'Due today');
  assert.deepEqual(data.upcoming.map(r => [r.id, r.amount_paise]),
    (await home(db)).commitments.map(r => [r.id, r.amountPaise]));
  const reminder = await details(db, data.overdue[0].id);
  assert.throws(() => reviewPayment(reminder, payment), /No payable/);
  assert.equal((await details(db, id)).scheduled, 102000);
});

test('exact paise, rate, dates and term validation reject unsafe drafts', async t => {
  const db = await fixture(t);
  assert.equal(prepare({ ...terms, amount: '125.05' }).amount, 12505);
  for (const invalid of [{ amount: '1.005' }, { amount: '1e2' }, { start: '2090-02-30' },
    { due: '2090-02-29' }, { principal: '0' }, { months: '2.5' }, { rate: '-1' }, { end: '2089-01-01' }]) {
    await assert.rejects(createCommitment(db, { ...terms, ...invalid }));
  }
  await assert.rejects(createCommitment(db, { ...terms, months: '1201' }), /cannot exceed 1,200 months/);
  assert.equal(await count(db, 'financial_commitments'), 0);
});

test('tracked flat and reducing schedules close principal exactly', async t => {
  const db = await fixture(t);
  for (const [method, principal, months, rate, emi, scheduled, interest, residual] of [
    ['flat', '12345.67', '17', '9.75', 82652, 1405092, 170525, 0],
    ['reducing', '150000', '48', '10', 380439, 18261059, 3261059, 0],
  ]) {
    const draft = { ...terms, method, principal, months, rate };
    assert.equal(prepare(draft).calculated, emi);
    const data = await details(db, await createCommitment(db, draft));
    assert.equal(data.scheduled, scheduled);
    assert.equal(data.scheduledInterest, interest);
    assert.equal(data.schedule.at(-1).closingPrincipalPaise, residual);
    assert.equal(data.next.emiPaise, generateLoanSchedule(data.item.loan)[0].emiPaise);
  }
});

test('interest-free EMI payments leave the last paise due until actually paid', async t => {
  const db = await fixture(t);
  const id = await createCommitment(db, { ...terms, amount: '333.33', months: '3', rate: '0' });
  for (const date of ['2090-01-31', '2090-02-28', '2090-03-28']) {
    const review = reviewPayment(await details(db, id), { ...payment, amount: '333.33', date });
    assert.equal(review.interestPaidPaise, 0);
    await review.save(db);
  }
  const partial = await details(db, id);
  assert.equal(partial.next.remaining, 1);
  const final = await reviewPayment(partial, { ...payment, amount: '0.01', date: '2090-03-29' }).save(db);
  assert.equal(final.outstandingPrincipalPaise, 0);
  const settled = await details(db, id);
  assert.equal(settled.open, 0);
  assert.equal(settled.scheduled, 100000);
  assert.equal(settled.scheduledInterest, 0);
  assert.equal(settled.payments.length, 4);
});

test('partial review, stale replay protection, month end, completion and preserved history', async t => {
  const db = await fixture(t);
  const id = await createCommitment(db, terms);
  const initial = await details(db, id);
  const first = reviewPayment(initial, { ...payment, amount: '5' });
  assert.equal(first.interestPaidPaise, 500);
  assert.equal(first.principalPaidPaise, 0);
  await first.save(db);
  await assert.rejects(first.save(db), /changed/);
  const partial = await details(db, id);
  assert.equal(partial.next.remaining, 50500);
  assert.equal(partial.item.next_due_date, terms.due);
  const rest = reviewPayment(partial, { ...payment, amount: '505' });
  const result = await rest.save(db);
  assert.equal(result.interestPaidPaise, 500);
  assert.equal(result.principalPaidPaise, 50000);
  assert.equal(result.outstandingPrincipalPaise, 50000);
  await assert.rejects(rest.save(db), /changed/);
  const next = await details(db, id);
  assert.equal(next.item.next_due_date, '2090-02-28');
  assert.equal(next.next.installment, 2);
  assert.equal(next.schedule[0].paid, 51000);
  assert.equal(next.item.progress, 0.5);
  assert.equal(next.payments.length, 2);
  const final = reviewPayment(next, { ...payment, date: '2090-02-28' });
  await final.save(db);
  const done = await details(db, id);
  assert.equal(done.item.status, 'Completed');
  assert.equal(done.item.next_due_date, null);
  assert.equal(done.item.loan.outstandingPrincipalPaise, 0);
  assert.equal(done.next, undefined);
  await assert.rejects(final.save(db));
  await assert.rejects(toggleArchive(db, done.item));
  assert.equal(await count(db, 'transactions'), 3);
  assert.equal(await count(db, 'commitment_payments'), 3);
});

test('metadata edits and archive/restore preserve terms, balances, dates and payment history', async t => {
  const db = await fixture(t);
  const id = await createCommitment(db, terms);
  await reviewPayment(await details(db, id), payment).save(db);
  const before = await details(db, id);
  await editCommitment(db, before.item, { name: 'Updated', notes: 'New note', provider: 'Other' });
  const edited = await details(db, id);
  assert.equal(edited.item.name, 'Updated');
  assert.equal(edited.item.provider, 'Other');
  assert.equal(edited.item.description, 'New note');
  assert.deepEqual(edited.item.loan, before.item.loan);
  assert.deepEqual(edited.schedule, before.schedule);
  await toggleArchive(db, edited.item);
  const archived = await dashboard(db, today);
  assert.equal(archived.archived.length, 1);
  assert.equal(archived.analytics.outstandingPrincipalPaise, 50000);
  assert.equal(archived.monthly, 0);
  await assert.rejects(reviewPayment(edited, payment).save(db));
  await toggleArchive(db, archived.archived[0]);
  const restored = await details(db, id);
  assert.deepEqual(restored.payments, before.payments);
  assert.equal(restored.item.next_due_date, before.item.next_due_date);
});

test('manual allocation, Activity, account, budget, savings, transfer and analytics reconcile', async t => {
  const db = await fixture(t);
  await createBudget(db, { name: 'Test', periodType: 'monthly', startDate: terms.start, totalLimitPaise: 100000 });
  const id = await createCommitment(db, terms);
  const plan = reviewPayment(await details(db, id), { ...payment, amount: '525' });
  assert.equal(plan.unappliedPaise, 1500);
  const result = await plan.save(db);
  await allocateUnappliedPayment(db, { paymentId: result.paymentId, installmentNumber: 2, amountPaise: 1200 });
  const data = await details(db, id);
  assert.equal(data.payments[0].available, 300);
  assert.equal(data.next.interest, 1000);
  assert.equal(data.next.principal, 200);
  assert.equal(data.next.remaining, 49800);
  assert.equal(data.item.paid, 52500);
  assert.deepEqual(await getLoanAnalyticsSummary(db), { outstandingPrincipalPaise: 49800, interestPaidPaise: 2000 });
  assert.equal((await getMonthlyFinanceOverview(db, terms.start, terms.due)).expensesPaise, 2000);
  assert.equal((await home(db)).budgets[0].spentPaise, 2000);
  assert.equal((await getAccountBalances(db)).find(a => a.id === 'a').current_balance_paise, -52500);
  const { entries } = await loadActivity(db);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].reported_paise, 2000);
  await assert.rejects(removeEntry(db, entries[0]), /linked/i);
  await assert.rejects(saveEntry(db, { ...entries[0], amountPaise: 1, type: 'expense',
    occurredAt: payment.date, description: 'changed', accountId: 'a', categoryId: 'cat_food' }, entries[0]));
  assert.equal(await count(db, 'savings_contributions'), 0);
  assert.equal(await count(db, 'account_transfers'), 0);
});

test('custom dates, invalid amounts, unavailable accounts and rollback protection', async t => {
  const db = await fixture(t);
  const id = await createCommitment(db, { ...terms, frequency: 'custom' });
  const { detail } = await paymentOptions(db, id);
  for (const bad of [{ amount: '-1' }, { amount: '0.006' }, { date: '2090-02-30' }, { override: '' }]) {
    assert.throws(() => reviewPayment(detail, { ...payment, override: '2090-04-05', ...bad }));
  }
  await db.runAsync("UPDATE accounts SET archived_at=CURRENT_TIMESTAMP WHERE id='b'");
  const entry = { ...payment, override: '2090-04-05' };
  await assert.rejects(reviewPayment(detail, { ...entry, accountId: 'b' }).save(db), /archived/);
  await assert.rejects(reviewPayment(detail, { ...entry, categoryId: 'cat_salary' }).save(db), /category/);
  await db.execAsync("CREATE TRIGGER fail_test BEFORE INSERT ON commitment_payments BEGIN SELECT RAISE(ABORT,'test rollback'); END;");
  await assert.rejects(reviewPayment(detail, entry).save(db), /test rollback/);
  assert.equal(await count(db, 'transactions'), 0);
  await db.execAsync('DROP TRIGGER fail_test');
  await reviewPayment(detail, entry).save(db);
  assert.equal((await details(db, id)).item.next_due_date, entry.override);
});

test('review of a changed loan cannot write a transaction, even if the initial split is unchanged', async t => {
  const db = await fixture(t);
  const id = await createCommitment(db, terms);
  const data = await details(db, id);
  const review = reviewPayment(data, payment);
  await editCommitment(db, data.item, { ...terms, provider: 'Updated' });
  await assert.rejects(review.save(db), /changed/);
  assert.equal(await count(db, 'transactions'), 0);
  assert.equal(await count(db, 'commitment_payments'), 0);
  const fresh = await details(db, id);
  await reviewPayment(fresh, payment).save(db);
  assert.equal((await details(db, id)).item.provider, 'Updated');
});

for (const method of ['flat', 'reducing']) {
  test(method + ' loan posts all 12 dues with zero closing principal', async t => {
    const db = await fixture(t);
    const draft = { ...terms, method, principal: '100000', rate: '8', months: '12' };
    const id = await createCommitment(db, draft);
    let data = await details(db, id);
    let paid = 0;
    for (let i = 1; i <= 12; i++) {
      assert.equal(data.next.installment, i);
      const amount = (data.next.remaining / 100).toFixed(2);
      const result = await reviewPayment(data, { ...payment, amount, date: data.item.next_due_date }).save(db);
      paid += result.principalPaidPaise;
      assert.equal(result.outstandingPrincipalPaise, 10000000 - paid);
      data = await details(db, id);
      assert.equal(data.item.completed, i === 12);
      assert.equal(data.conflict, false);
    }
    assert.equal(paid, 10000000);
    assert.equal(data.payments.length, 12);
    assert.equal(data.item.loan.outstandingPrincipalPaise, 0);
    assert.equal(data.open, 0);
    assert.equal(data.scheduled, paid + data.scheduledInterest);
    assert.equal((await dashboard(db, today)).analytics.outstandingPrincipalPaise, 0);
  });
}

test('previously closed loan with residual principal is flagged without rewriting payments', async t => {
  const db = await fixture(t);
  const id = await createCommitment(db, terms);
  await reviewPayment(await details(db, id), payment).save(db);
  await db.runAsync("UPDATE financial_commitments SET is_active=0, remaining_installments=0 WHERE id=?", id);
  const before = await db.getAllAsync('SELECT * FROM commitment_payments');
  const data = await details(db, id);
  assert.equal(data.item.status, 'Needs review');
  assert.equal(data.item.completed, false);
  assert.throws(() => reviewPayment(data, payment), /Review the loan/);
  assert.deepEqual(await db.getAllAsync('SELECT * FROM commitment_payments'), before);
});

test('EMI guard rejects pre-start dates and non-advancing overrides before any posting', async t => {
  const db = await fixture(t);
  const id = await createCommitment(db, terms);
  const original = await details(db, id);
  const { recordCommitmentPayment } = require('../src/core/commitment-payments.ts');
  const valid = reviewPayment(original, payment).request;
  for (const date of ['2089-12-31', '2090-01-31', '2090-01-03']) {
    assert.throws(() => reviewPayment(original, { ...payment, override: date }), /Next due/);
    await assert.rejects(recordCommitmentPayment(db, { ...valid, nextDueDate: date }), /Next due/);
  }
  assert.throws(() => reviewPayment(original, { ...payment, date: '2089-12-31' }), /before the loan/);
  await assert.rejects(recordCommitmentPayment(db, { ...valid, paidAt: '2089-12-31T12:00:00' }), /before the loan/);
  assert.deepEqual(await details(db, id), original);
  assert.equal(await count(db, 'transactions'), 0);
});

test('early, partial and missed EMI dates preserve local calendar day and prior history', async t => {
  const db = await fixture(t);
  const id = await createCommitment(db, { ...terms, start: '2024-01-01', due: '2024-01-31', months: '3', principal: '1500' });
  const pay = async (amount, date) => reviewPayment(await details(db, id), { ...payment, amount, date }).save(db);
  const first = await pay('10', '2024-01-01');
  assert.equal((await details(db, id)).item.next_due_date, '2024-01-31');
  const history = () => db.getFirstAsync('SELECT * FROM commitment_payments WHERE id=?', first.paymentId);
  const row = await history();
  assert.equal(row.paid_at.slice(0, 10), '2024-01-01');
  await pay('505', '2024-01-02');
  assert.equal((await details(db, id)).item.next_due_date, '2024-02-29');
  assert.equal((await dashboard(db, '2024-04-01')).overdue.length, 1);
  await pay('515', '2024-04-01');
  const next = await details(db, id);
  assert.equal(next.item.next_due_date, '2024-03-29');
  assert.equal(next.next.installment, 3);
  assert.equal(next.item.loan.outstandingPrincipalPaise, 50000);
  assert.deepEqual(await history(), row);
  const entry = (await loadActivity(db)).entries.find(r => r.id === first.transactionId);
  await assert.rejects(saveEntry(db, { accountId:'a', categoryId:'cat_food', type:'expense', description:'EMI',
    occurredAt:'2023-12-31', amountPaise:1000 }, entry), /before the loan/);
  assert.deepEqual(await history(), row);
});

test('manual allocation moves a reminder only when fully paid and clears the last one', async t => {
  const db = await fixture(t);
  const id = await createCommitment(db, { ...terms, principal:'1500', months:'3' });
  const { paymentId } = await reviewPayment(await details(db,id), { ...payment, amount:'1545' }).save(db);
  const apply = (installmentNumber, amountPaise) => allocateUnappliedPayment(db, { paymentId, installmentNumber, amountPaise });
  await apply(2, 1000);
  assert.equal((await details(db,id)).item.next_due_date, '2090-02-28');
  await apply(2, 50500);
  assert.equal((await details(db,id)).item.next_due_date, '2090-03-28');
  await apply(3, 51500);
  const data = await details(db,id);
  assert.equal(data.item.next_due_date, null);
  assert.equal(data.item.loan.outstandingPrincipalPaise, 0);
  assert.equal(data.item.completed, true);
  assert.equal(await count(db,'transactions'), 1);
});
