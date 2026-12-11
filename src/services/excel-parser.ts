import {strFromU8,unzipSync} from 'fflate';
import type {Tx,TxType} from '../types';
import {db} from './db';

const aliases:Record<string,string[]>={date:['date','transaction date'],description:['description','original description'],merchant:['merchant','merchant name'],amount:['amount','amount (inr)','amount (₹)'],type:['type','transaction type'],category:['category'],account:['account','card or account'],payment:['payment method','payment'],classification:['classification','expense classification'],notes:['notes','note'],tags:['tags','tag'],referenceNumber:['reference number','reference'],transactionId:['transaction id','id']};
const text=(v:unknown)=>String(v??'').trim();
const normalize=(v:unknown)=>text(v).toLowerCase().replace(/\s+/g,' ');
function parseXml(xml:string):Document{const doc=new DOMParser().parseFromString(xml,'application/xml');if(doc.getElementsByTagName('parsererror').length)throw new Error('The workbook contains invalid XML.');return doc;}
function zipPath(path:string){const parts:string[]=[];for(const item of path.split('/')){if(!item||item==='.')continue;if(item==='..')parts.pop();else parts.push(item)}return parts.join('/')}
function columnIndex(address:string){const letters=address.match(/^[A-Z]+/i)?.[0]?.toUpperCase()||'';let n=0;for(const c of letters)n=n*26+c.charCodeAt(0)-64;return n-1}
function excelDate(serial:number){const date=new Date(Date.UTC(1899,11,30)+Math.floor(serial)*86400000);return `${date.getUTCFullYear()}-${String(date.getUTCMonth()+1).padStart(2,'0')}-${String(date.getUTCDate()).padStart(2,'0')}`}
function asDate(value:unknown){if(typeof value==='number')return excelDate(value);const raw=text(value);if(/^\d{4}-\d{2}-\d{2}/.test(raw))return raw.slice(0,10);const date=new Date(raw);return Number.isNaN(date.valueOf())?'':`${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`}
function asAmount(value:unknown){if(typeof value==='number')return value;const raw=text(value),negative=/^\(.*\)$/.test(raw);const amount=Number(raw.replace(/[₹,\s]|INR/gi,'').replace(/[()]/g,''));return negative?-amount:amount}
function cellValue(cell:Element,strings:string[]):unknown{const type=cell.getAttribute('t');if(type==='inlineStr')return cell.getElementsByTagName('t')[0]?.textContent||'';const value=cell.getElementsByTagName('v')[0]?.textContent||'';if(type==='s')return strings[Number(value)]||'';if(type==='b')return value==='1';if(type==='str'||type==='d')return value;if(value==='')return '';const number=Number(value);return Number.isFinite(number)?number:value}

export function parseExcelTransactions(data:ArrayBuffer,source='linked-workbook'):Tx[]{
  const files=unzipSync(new Uint8Array(data));
  const xml=(name:string)=>{const file=files[name];if(!file)throw new Error(`Workbook is missing ${name}.`);return strFromU8(file)};
  const workbook=parseXml(xml('xl/workbook.xml'));
  const sheetNodes=Array.from(workbook.getElementsByTagName('sheet'));
  const selected=sheetNodes.find(s=>normalize(s.getAttribute('name'))==='transactions')||sheetNodes[0];
  if(!selected)throw new Error('Workbook has no worksheets.');
  const relId=selected.getAttribute('r:id')||selected.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
  const rels=parseXml(xml('xl/_rels/workbook.xml.rels'));
  const rel=Array.from(rels.getElementsByTagName('Relationship')).find(x=>x.getAttribute('Id')===relId);
  if(!rel)throw new Error('Could not locate the Transactions worksheet.');
  const target=rel.getAttribute('Target')||'';const sheetPath=zipPath(target.startsWith('/')?target:`xl/${target}`);
  const sheet=parseXml(xml(sheetPath));
  const sharedFile=files['xl/sharedStrings.xml'];
  const shared=sharedFile?Array.from(parseXml(strFromU8(sharedFile)).getElementsByTagName('si')).map(si=>Array.from(si.getElementsByTagName('t')).map(t=>t.textContent||'').join('')):[];
  const rows=new Map<number,unknown[]>();
  for(const row of Array.from(sheet.getElementsByTagName('row'))){const r=Number(row.getAttribute('r'));const cells=Array.from(row.getElementsByTagName('c'));const values:unknown[]=[];for(const cell of cells){const ci=columnIndex(cell.getAttribute('r')||'');if(ci>=0)values[ci]=cellValue(cell,shared)}rows.set(r,values)}
  let headerRow=-1;let headers:string[]=[];
  for(const [r,values] of rows){const candidate=values.map(normalize);if(candidate.some(v=>aliases.date.includes(v))&&candidate.some(v=>aliases.description.includes(v))&&candidate.some(v=>aliases.amount.includes(v))){headerRow=r;headers=candidate;break}}
  if(headerRow<0)throw new Error('Could not find Date, Description, and Amount columns in the workbook.');
  const col=(field:string)=>headers.findIndex(h=>aliases[field].includes(h));
  const get=(row:unknown[],field:string)=>{const i=col(field);return i<0?'':row[i]};
  const usedIds=new Set<string>();const result:Tx[]=[];
  for(const [rowNumber,row] of rows){if(rowNumber<=headerRow||!row.some(v=>text(v)))continue;
    const date=asDate(get(row,'date'));const description=text(get(row,'description'));const amount=asAmount(get(row,'amount'));
    if(!date||!description||!Number.isFinite(amount)||amount<=0)continue;
    const rawType=text(get(row,'type')).toLowerCase();const type=(rawType||'expense') as TxType;if(!['expense','income','transfer','refund'].includes(type))continue;
    const suppliedId=text(get(row,'transactionId'));if(suppliedId&&usedIds.has(suppliedId))throw new Error(`Duplicate Transaction ID: ${suppliedId}`);if(suppliedId)usedIds.add(suppliedId);
    const merchant=text(get(row,'merchant'))||description;
    result.push({id:`xlsx:${source}:${suppliedId||rowNumber}`,date,description,merchant,amount,type,category:text(get(row,'category'))||'Uncategorized',account:text(get(row,'account'))||'Excel workbook',payment:text(get(row,'payment'))||'Excel',classification:text(get(row,'classification'))||undefined,notes:text(get(row,'notes'))||undefined,tags:text(get(row,'tags')).split(',').map(x=>x.trim()).filter(Boolean),referenceNumber:text(get(row,'referenceNumber'))||undefined,importSource:source,reviewed:false});
  }
  return result;
}

export async function replaceLinkedTransactions(records:Tx[]){
  await db.transaction('rw',db.transactions,async()=>{
    const ids=await db.transactions.where('importSource').equals('linked-workbook').primaryKeys();
    if(ids.length)await db.transactions.bulkDelete(ids);
    if(records.length)await db.transactions.bulkAdd(records);
  });
}
