import type { SQLiteDatabase as DB } from 'expo-sqlite';
import { EXPENSE_AMOUNT_SQL } from '../core/financial-analytics';
import { signedTotal } from '../core/report-source';
import { rupees } from './operations';
import { until } from './report-range';
import type { Period } from './period';

type Row={id:string;day:string;label:string;description:string;account:string;amount:number};
export async function listing(db:DB,input:string,range:Period){
  let s=input;
  s=s.replace(/\bfrom account /,'from ').replace(/\b(?:in|using) account /,'using ')
    .replace(/\b(?:in|from) the /,'from ');
  const account=s.match(/\b(?:using|from|in(?! category )|account) (?:my )?(.+?)(?: account)?(?= (?:for|category|containing|with) |$)/);
  if(account)s=s.replace(account[0],'').trim();
  const category=s.match(/\b(?:for category|in category|category) (.+)$/);
  if(category)s=s.replace(category[0],'').trim();
  const filter=s.match(/\b(income|expenses?) transactions?\b/);
  const type=filter?(filter[1]==='income'?'income':'expense'):'';
  const term=s.match(/(?:transactions? (?:for|with|containing)|^find) (.+)$/)?.[1]??'';
  if(!term&&!/^(?:show|list|search|find)(?: me)?(?: my)?(?: last five)?(?: (?:income|expense|expenses))? transactions?$/.test(s.replace(/\s+/g,' ')))
    return {message:'Specify transactions, an optional type, category, account and supported period.'};
  async function resolve(key:'accounts'|'categories',name:string){
    const rows=await db.getAllAsync<{id:string}>(key==='accounts'?
      'SELECT id FROM accounts WHERE lower(name)=?':
      "SELECT id FROM categories WHERE lower(name)=? AND (?='' OR type=?)",
      ...(key==='accounts'?[name]:[name,type,type]));
    return rows.length===1?rows[0].id:null;
  }
  const a=account?await resolve('accounts',account[1]):'';
  const c=category?await resolve('categories',category[1]):'';
  if(a===null||c===null)return {message:'Use a unique account or category name.'};
  const end=until(range);
  // Typed searches use economic classifications. Untyped Activity retains gross movements.
  const source=type?
    `SELECT t.id,t.occurred_at,t.account_id,t.category_id,t.type label,
      CASE WHEN t.type='expense' THEN ${EXPENSE_AMOUNT_SQL} ELSE t.amount_paise END amount,
      coalesce(x.description,e.description,'Adjustment') description,x.payment_method
      FROM card_report_entries t JOIN accounts ac ON ac.id=t.account_id
      LEFT JOIN transactions x ON x.id=t.id LEFT JOIN card_events e ON 'card:'||e.id=t.id
      WHERE t.type=? AND (t.type!='income' OR ac.type!='credit')`:
    `SELECT t.id,t.occurred_at,t.account_id,t.category_id,coalesce(o.label,
      (SELECT kind FROM card_events WHERE purchase=t.id),
      (SELECT fc.name FROM commitment_payments cp JOIN financial_commitments fc ON fc.id=cp.commitment_id WHERE cp.transaction_id=t.id LIMIT 1),t.type) label,
      t.amount_paise amount,t.description,t.payment_method
      FROM transactions t LEFT JOIN personal_postings o ON o.transaction_id=t.id
      UNION ALL SELECT 'card:'||id,day,card,category_id,kind,amount,description,NULL FROM card_effects WHERE cash_delta<>0 OR spending<>0`;
  const rows=await db.getAllAsync<Row>(`WITH movements AS (${source})
    SELECT m.id,substr(m.occurred_at,1,10) day,m.label,m.amount,m.description,a.name account
    FROM movements m JOIN accounts a ON a.id=m.account_id LEFT JOIN categories c ON c.id=m.category_id
    WHERE m.occurred_at>=? AND m.occurred_at<? AND m.amount<>0
    AND (?='' OR m.account_id=?) AND (?='' OR m.category_id=?)
    AND (?='' OR instr(lower(coalesce(m.description,'')||' '||coalesce(c.name,'')||' '||coalesce(m.payment_method,'')||' '||
      coalesce((SELECT json_extract(j.new_values_json,'$.notes') FROM change_logs j WHERE j.entity_type='entry' AND j.entity_id=m.id ORDER BY j.rowid DESC LIMIT 1),'')),?)>0)
    ORDER BY m.occurred_at DESC,m.id DESC LIMIT 5`,
    ...(type?[type]:[]),range.from,end,a,a,c,c,term,term);
  const header=(type?'Reported '+type:'Activity movements')+' · '+range.from+' – '+range.to;
  return {record:rows.length===1?rows[0].id:undefined,message:header+'\n'+(rows.length?'Up to five matches\n'+rows.map(r=>
    [r.day,r.label,r.description,rupees(signedTotal(0,r.amount)),r.account,r.id].join(' · ')).join('\n'):'No matching records.')};
}
