import {useEffect,useRef,useState} from 'react';
import Head from 'next/head';
import {ArrowRight,LockKeyhole} from 'lucide-react';
import {getTracker,dispatchCheckout} from '../../lib/meta-pixel.cjs';
import styles from '../../styles/CheckoutReview.module.css';
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n/100);
export default function CheckoutReview({enabled}){
  const [draft,setDraft]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[result,setResult]=useState(null);
  const requestPending=useRef(false);
  const [form,setForm]=useState({name:'',email:'',line1:'',line2:'',city:'',state:'PA',postal_code:'',country:'US'});
  useEffect(()=>{try{const d=JSON.parse(sessionStorage.getItem('localjagoff-checkout-draft'));if(!d?.items?.length)throw Error();setDraft(d);}catch{setError('Your checkout cart is empty. Return to the shop to select your items.');}},[]);
  useEffect(()=>{const restored=e=>{if(e.persisted){requestPending.current=false;setBusy(false);}};window.addEventListener('pageshow',restored);return()=>window.removeEventListener('pageshow',restored);},[]);
  function change(k,v){setForm(f=>({...f,[k]:v}));setResult(null);setError('');}
  async function request(pay=false){if(requestPending.current)return;requestPending.current=true;setBusy(true);setError('');let navigating=false;try{
    const response=await fetch('/api/create-checkout-session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      items:draft.items,coupon:draft.coupon,address:form,name:form.name,email:form.email,action:pay?'pay':'quote',
      ...(pay?{quote_token:result.token}:{}),measurement_consent:getTracker()?.allowed()===true})});
    const body=await response.json();if(!response.ok)throw Error(body.error||'Checkout is unavailable.');
    if(pay){if(!body.url)throw Error('Checkout is unavailable.');await dispatchCheckout(getTracker(),body,ms=>new Promise(resolve=>window.setTimeout(resolve,ms)));window.location.href=body.url;navigating=true;}
    else setResult(body);
  }catch(e){setError(e.message);}finally{if(!navigating){requestPending.current=false;setBusy(false);}}}
  return <main className={styles.page}><Head><title>Review Checkout | Local Jagoff</title><meta name="robots" content="noindex,nofollow"/></Head>
    <h1>Delivery &amp; Order Total</h1>{!enabled?<p>Checkout review is not enabled.</p>:<>
    {error&&<p role="alert" className={styles.error}>{error}</p>}
    <form onSubmit={e=>{e.preventDefault();request(false);}} className={styles.form}>
      {[['name','Full name'],['email','Email'],['line1','Street address'],['line2','Apartment / suite (optional)'],['city','City'],['state','State'],['postal_code','ZIP code']].map(([k,label])=><label key={k}>{label}<input required={k!=='line2'} type={k==='email'?'email':'text'} autoComplete={{name:'name',email:'email',line1:'shipping address-line1',line2:'shipping address-line2',city:'shipping address-level2',state:'shipping address-level1',postal_code:'shipping postal-code'}[k]} maxLength={k==='state'?2:200} value={form[k]} onChange={e=>change(k,k==='state'?e.target.value.toUpperCase():e.target.value)}/></label>)}
      <button disabled={busy||!draft} type="submit">Review Total <ArrowRight size={18}/></button>
    </form>
    {result?.quote&&<section className={styles.summary}><h2>Order Summary</h2><dl>
      <div><dt>Merchandise after discounts</dt><dd>{money(result.quote.amount)}</dd></div><div><dt>Standard shipping</dt><dd>{money(result.quote.shipping)}</dd></div>
      <div><dt>Sales tax</dt><dd>{money(result.quote.tax)}</dd></div><div className={styles.total}><dt>Total</dt><dd>{money(result.quote.total)}</dd></div>
    </dl><button disabled={busy} onClick={()=>request(true)}><LockKeyhole size={18}/> Pay {money(result.quote.total)}</button></section>}
    </>}
  </main>;
}
export function getServerSideProps(){if(process.env.STRIPE_NORMAL_CHECKOUT_ENABLED==='true')return {redirect:{destination:'/cart',permanent:false}};return {props:{enabled:process.env.PA_TAX_ENABLED==='true'}};}
