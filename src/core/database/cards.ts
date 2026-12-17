import type { SQLiteDatabase as DB } from 'expo-sqlite';

// No backfill. A purchase link is created only when a new card charge posts.
export const cardDDL = `
CREATE TABLE card_events(
 seq INTEGER PRIMARY KEY,
 id TEXT NOT NULL UNIQUE,
 card TEXT NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
 kind TEXT NOT NULL CHECK(kind IN ('opening','purchase','payment','refund','reverse','statement')),
 day TEXT NOT NULL,
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 0 AND 9007199254740991),
 funding TEXT REFERENCES accounts(id) ON DELETE RESTRICT,
 purchase TEXT UNIQUE REFERENCES transactions(id) ON DELETE RESTRICT,
 original TEXT REFERENCES card_events(id) ON DELETE RESTRICT,
 due TEXT,
 ceiling INTEGER CHECK(typeof(ceiling)='integer' AND ceiling BETWEEN 0 AND 9007199254740991 OR ceiling IS NULL),
 description TEXT NOT NULL,
 CHECK((kind='purchase')=(purchase IS NOT NULL)),
 CHECK((kind='payment')=(funding IS NOT NULL)),
 CHECK((kind IN ('refund','reverse'))=(original IS NOT NULL)),
 CHECK(kind='statement' OR due IS NULL),
 CHECK(kind='opening' OR ceiling IS NULL),
 CHECK(amount>0 OR kind IN ('opening','statement'))
);
CREATE INDEX card_dates ON card_events(card,day,seq);
CREATE INDEX card_original ON card_events(original);
CREATE UNIQUE INDEX card_anchor ON card_events(card) WHERE kind='opening';
CREATE UNIQUE INDEX card_close ON card_events(card,day) WHERE kind='statement';
CREATE UNIQUE INDEX card_reverse ON card_events(original) WHERE kind='reverse';
CREATE TRIGGER card_keep BEFORE UPDATE ON card_events BEGIN SELECT RAISE(ABORT,'Immutable card event'); END;
CREATE TRIGGER card_retain BEFORE DELETE ON card_events BEGIN SELECT RAISE(ABORT,'Immutable card event'); END;
CREATE TRIGGER card_lock BEFORE UPDATE ON transactions
 WHEN EXISTS(SELECT 1 FROM card_events WHERE purchase=OLD.id)
 OR (NEW.account_id<>OLD.account_id AND EXISTS(SELECT 1 FROM accounts WHERE id IN (NEW.account_id,OLD.account_id) AND type='credit'))
 BEGIN SELECT RAISE(ABORT,'Use a card reversal'); END;
CREATE TRIGGER card_charge AFTER INSERT ON transactions
 WHEN NEW.type='expense' AND EXISTS(SELECT 1 FROM accounts WHERE id=NEW.account_id AND type='credit')
 BEGIN
 INSERT INTO card_events(id,card,kind,day,amount,purchase,description)
 VALUES ('charge:'||NEW.id,NEW.account_id,'purchase',substr(NEW.occurred_at,1,10),NEW.amount_paise,NEW.id,NEW.description);
 END;
CREATE VIEW card_effects AS
 SELECT e.*,coalesce(e.funding,o.funding) cash_id,
 CASE WHEN e.kind='payment' THEN -e.amount WHEN o.kind='payment' THEN e.amount ELSE 0 END cash_delta,
 CASE WHEN e.kind='refund' OR o.kind='purchase' AND e.kind='reverse' THEN -e.amount
      WHEN o.kind='refund' THEN e.amount ELSE 0 END spending,
 CASE WHEN e.kind='purchase' THEN e.amount WHEN e.kind IN ('payment','refund') THEN -e.amount
      WHEN e.kind='reverse' THEN CASE o.kind WHEN 'purchase' THEN -e.amount ELSE e.amount END ELSE 0 END delta,
 t.category_id,t.id source_id
 FROM card_events e LEFT JOIN card_events o ON o.id=e.original
 LEFT JOIN card_events p ON p.id=o.original
 LEFT JOIN transactions t ON t.id=coalesce(e.purchase,o.purchase,p.purchase);
CREATE VIEW card_report_entries AS
 SELECT * FROM personal_report_entries
 UNION ALL SELECT 'card:'||id,card,category_id,'expense',spending,day FROM card_effects WHERE spending<>0;
`;

export type Event = {
  seq:number; id:string; card:string; kind:'purchase'|'refund'|'payment'|'reverse'|'statement'|'opening';
  day:string; amount:number; original:string|null; description:string; purchase:string|null;
  due:string|null; ceiling:number|null; funding:string|null; cash_id:string|null;
  cash_delta:number; spending:number; delta:number; linked:number; cash_name:string|null;
};

export function cardDay(day:string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0,10)===day;
}

function sum(a:number,b:number) {
  if (!Number.isSafeInteger(a+b)) throw Error('Card balance exceeds safe paise.');
  return a+b;
}

// Replay in posting-date order after every correction. Statements are explicit
// issuer dates, with balances calculated through the close of that day.
export function replay(rows:Event[]) {
  const anchor=rows.find(e=>e.kind==='opening');
  let balance=anchor?.amount ?? null;
  const known=new Map<string,Event>();
  const voided=new Set<string>();
  const refunded=new Map<string,number>();
  const statements: {day:string;due:string|null;balance:number|null;start?:string;movement:number}[]=[];
  let movement=0;
  const ordered=[...rows].sort((a,b)=>a.day.localeCompare(b.day) ||
    Number(a.kind==='statement')-Number(b.kind==='statement') || a.seq-b.seq);
  for(const e of ordered) {
    if(!cardDay(e.day)||!Number.isSafeInteger(e.amount)||!e.description.trim()||
       (e.due!==null && (!cardDay(e.due)||e.due<e.day))) throw Error('Card date or amount is invalid.');
    if(e.kind==='opening') continue;
    if(e.kind==='statement'){
      if(e.amount!==0) throw Error('Card statement must not move funds.');
      statements.push({day:e.day,due:e.due,balance:anchor && e.day>=anchor.day?balance:null,
        start:statements.at(-1)?.day,movement});
      movement=0;
      continue;
    }
    const o=known.get(e.original ?? '');
    if(e.original!==null && (!o || o.seq>=e.seq || voided.has(o.id) || o.linked))
      throw Error('Card original is unavailable or linked to a commitment.');
    if(e.kind==='refund'){
      if(o?.kind!=='purchase') throw Error('Card refund requires a purchase.');
      const total=sum(refunded.get(o.id)??0,e.amount);
      if(total>o.amount) throw Error('Card refund exceeds the purchase.');
      refunded.set(o.id,total);
    }
    if(e.kind==='reverse'){
      if(!o || o.kind==='reverse'||o.amount!==e.amount||refunded.get(o.id))
        throw Error('Card reversal requires an intact original. Reverse refunds first.');
      if(o.kind==='refund') refunded.set(o.original!,sum(refunded.get(o.original!)??0,-o.amount));
      voided.add(o.id);
    }
    known.set(e.id,e);
    movement=sum(movement,e.delta);
    if(anchor && e.day<anchor.day) {
      if(e.seq>anchor.seq || e.kind==='payment') throw Error('Card entry predates the opening balance.');
      continue;
    }
    if(e.kind==='payment' && (balance===null || e.amount>balance || !anchor || e.seq<anchor.seq))
      throw Error('Card payment exceeds outstanding or opening is unknown.');
    if(balance!==null) balance=sum(balance,e.delta);
  }
  const available=anchor?.ceiling!=null && balance!==null ? sum(anchor.ceiling,-Math.max(0,balance)):null;
  return {rows:ordered,anchor,balance,available,statements,voided,refunded};
}

export async function cardBooks(db:DB) {
  const rows=await db.getAllAsync<Event & {invalid:number}>(`
    SELECT e.*,f.name cash_name, EXISTS(SELECT 1 FROM commitment_payments WHERE transaction_id=e.source_id) linked,
    (a.type!='credit' OR (e.funding IS NOT NULL AND f.type NOT IN ('cash','bank','wallet')) OR
    (e.kind='purchase' AND (t.type!='expense' OR t.account_id!=e.card OR t.amount_paise!=e.amount OR
      substr(t.occurred_at,1,10)!=e.day OR t.description!=e.description))) invalid
    FROM card_effects e JOIN accounts a ON a.id=e.card LEFT JOIN accounts f ON f.id=e.cash_id
    LEFT JOIN transactions t ON t.id=e.purchase ORDER BY e.seq`);
  const groups=new Map<string,Event[]>();
  for(const row of rows){
    if(row.invalid) throw Error('Card relationship mismatch.');
    if(!groups.has(row.card)) groups.set(row.card,[]);
    groups.get(row.card)!.push(row);
  }
  return new Map([...groups].map(([id,list])=>[id,replay(list)]));
}
