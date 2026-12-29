import admin from '../../lib/tax-admin.cjs';
export const config={api:{bodyParser:{sizeLimit:'32kb'}}};
export default function handler(req,res){return admin.createHandler().call(null,req,res);}
