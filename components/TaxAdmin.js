import {useEffect,useState} from 'react';
import Head from 'next/head';
import {RefreshCw} from 'lucide-react';
import styles from '../styles/TaxAdmin.module.css';
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
const labels={grossSales:'PA gross merchandise',discounts:'Discounts',exemptSales:'Exempt merchandise',
  taxableSales:'Taxable merchandise',shipping:'Shipping',taxableShipping:'Taxable shipping',
  stateTax:'PA state tax',alleghenyTax:'Allegheny additional tax',philadelphiaTax:'Philadelphia additional tax',
  refunds:'Refunds',taxAdjustments:'Tax refunded',netTax:'Net PA tax collected',
  netTaxableSales:'Net taxable merchandise',netExemptSales:'Net exempt merchandise'};
export default function TaxAdmin(){
  const [data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [period,setPeriod]=useState({start:'',end:''});
  async function load(){
    setBusy(true);setError('');
    try{
      const q=new URLSearchParams();
      if(period.start)q.set('start',period.start);if(period.end)q.set('end',period.end);
      const r=await fetch('/api/tax-admin?'+q),body=await r.json();
      if(!r.ok)throw Error(body.error);setData(body);
    }catch(e){setError(e.message);}finally{setBusy(false);}
  }
  useEffect(()=>{load();},[]);
  return <main className={styles.page}>
    <Head><title>PA Tax | Local Jagoff Admin</title><meta name="robots" content="noindex,nofollow"/></Head>
    <header className={styles.header}><h1>PA Tax Report</h1><nav>
      <button onClick={load} disabled={busy} title="Refresh" aria-label="Refresh"><RefreshCw size={18}/></button></nav></header>
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    {!data&&!error&&<p>Loading records...</p>}
    {data&&<><p className={styles.notice}>{data.coverage}</p>
      <form className={styles.period} onSubmit={e=>{e.preventDefault();load();}}>
        <label>Period start<input type="date" required value={period.start||data.period.start} onChange={e=>setPeriod(p=>({...p,start:e.target.value}))}/></label>
        <label>Period end (exclusive)<input type="date" required value={period.end||data.period.end} onChange={e=>setPeriod(p=>({...p,end:e.target.value}))}/></label>
        <button type="submit" disabled={busy}>Apply period</button>
      </form>
      <dl className={styles.metrics}>{Object.entries(data.filing).map(([key,value])=><div key={key}><dt>{labels[key]}</dt><dd>{money(value)}</dd></div>)}</dl>
    </>}
  </main>;
}
