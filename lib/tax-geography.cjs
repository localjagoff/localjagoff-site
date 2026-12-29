const {fail}=require('./wanted-policy.cjs');
const normalize=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'');
async function resolve(address,fetcher=fetch) {
  if(address.country!=='US'||!require('./us-delivery.cjs').validState(address.state))fail('Unsupported shipping jurisdiction.',409);
  if(address.state!=='PA')return null;
  const url=new URL('https://geocoding.geo.census.gov/geocoder/geographies/address');
  for(const [key,value] of Object.entries({street:address.line1,city:address.city,state:address.state,
    zip:address.postal_code,benchmark:'Public_AR_Current',vintage:'Current_Current',format:'json'}))url.searchParams.set(key,value);
  let result;
  try {const response=await fetcher(url,{signal:AbortSignal.timeout(8000)});if(!response.ok)throw Error();result=await response.json();}
  catch {fail('Address jurisdiction lookup is unavailable. No order was placed.',503);}
  const matches=result?.result?.addressMatches;
  if(!Array.isArray(matches)||matches.length!==1)fail('Address county needs manual verification.',409);
  const match=matches[0],parts=match.addressComponents||{};
  const matchedStreet=String(match.matchedAddress||'').split(',')[0];
  // Deliberately strict: an address correction/abbreviation needs a new quote, never a ZIP guess.
  if(parts.state!=='PA'||normalize(parts.city)!==normalize(address.city)||
    String(parts.zip)!==address.postal_code.slice(0,5)||normalize(matchedStreet)!==normalize(address.line1))
    fail('Review the standardized street address before requesting a tax quote.',409);
  const counties=match.geographies?.Counties;
  if(!Array.isArray(counties)||counties.length!==1||counties[0].STATE!=='42'||!counties[0].NAME||!/^42[0-9]{3}$/.test(counties[0].GEOID))
    fail('Address county needs manual verification.',409);
  const county=String(counties[0].NAME).replace(/ County$/,'');
  if((county==='Allegheny')!==(counties[0].GEOID==='42003')||
    (county==='Philadelphia')!==(counties[0].GEOID==='42101'))fail('Address county needs manual verification.',409);
  return {state:'PA',county,countyGeoid:counties[0].GEOID,confidence:'MATCHED_ADDRESS',
    provider:'US_CENSUS',benchmark:'Public_AR_Current',vintage:'Current_Current',
    matchedAddress:match.matchedAddress,limitations:'Interpolated address match; ambiguous or corrected addresses fail closed.'};
}
module.exports={resolve};
