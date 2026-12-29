const prefixes = ['/wanted', '/admin/wanted', '/api/wanted', '/images/wanted'];
function isRetiredCustomOrderPath(pathname) {
  if (typeof pathname !== 'string') return false;
  try { pathname = decodeURIComponent(pathname).toLowerCase(); } catch { return false; }
  return prefixes.some(prefix => pathname === prefix || pathname.startsWith(prefix + '/'));
}
function gone() {
  return new Response(null,{status:410,headers:{
    'Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer',
  }});
}
module.exports={isRetiredCustomOrderPath,gone};
