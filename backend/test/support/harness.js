// Backend real (rotas, controllers, serviços, schemas) com Mongo e Mercado Pago simulados.
Object.assign(process.env, {
  JWT_SECRET: 'teste',
  ADMIN_KEY: 'x'.repeat(40),
  MP_ACCESS_TOKEN: 'TEST-x',
  MP_PUBLIC_KEY: 'TEST-00000000-1111-2222-3333-444444444444',
  MP_WEBHOOK_SECRET: 's',
  APP_URL: 'https://exemplo.test',
  PLAN_PRICE_MENU: '19.99',
  PLAN_PRICE_STOREFRONT: '19.99',
  PLAN_PRICE_MENU_50: '39.99',
  PLAN_PRICE_MENU_100: '59.99',
  MINIO_ENDPOINT: 'http://127.0.0.1:1',
  MINIO_ACCESS_KEY: 'a',
  MINIO_SECRET_KEY: 'b',
  MINIO_BUCKET: 'c',
  MINIO_PUBLIC_URL: 'http://x/c'
});
const get = (o, p) =>
  p
    .split('.')
    .reduce(
      (a, k) => (a == null ? undefined : Array.isArray(a) && !/^\d+$/.test(k) ? a.map((x) => x?.[k]) : a[k]),
      o
    );
const v = (x) => (x instanceof Date ? x.getTime() : x);
const eq = (a, b) => (Array.isArray(a) ? a.some((x) => v(x) === v(b)) : v(a ?? null) === v(b ?? null));
const match = (o, q) =>
  Object.entries(q).every(([k, c]) => {
    if (k === '$or') return c.some((x) => match(o, x));
    const a = get(o, k);
    if (c && typeof c === 'object' && !(c instanceof Date) && !c._bsontype)
      return Object.entries(c).every(([op, x]) =>
        (
          ({
            $ne: () => !eq(a, x),
            $lt: () => a != null && v(a) < v(x),
            $gt: () => a != null && v(a) > v(x),
            $in: () => x.some((y) => eq(a, y)),
            $exists: () => (a !== undefined) === x,
            $regex: () => [].concat(a ?? []).some((y) => new RegExp(x).test(y))
          })[op] ||
          (() => {
            throw Error('op ' + op);
          })
        )()
      );
    if (c && c._bsontype) return String(a) === String(c);
    return eq(a, c);
  });
const setp = (o, p, x) => {
  const ks = p.split('.');
  const l = ks.pop();
  ks.reduce((a, k) => (a[k] ??= {}), o)[l] = x;
};
const wait = () => new Promise((r) => setTimeout(r, 2));
const db = {};
for (const n of ['User', 'PendingSignup', 'BillingEvent', 'Tag', 'Event', 'Customer']) {
  const M = require('../../models/' + n);
  const rows = (db[n] = []);
  const uniq = { User: ['id', 'slug'], PendingSignup: ['_id'], BillingEvent: ['_id'] }[n] || [];
  const q = (fn, many) => {
    let lean = false;
    const c = {
      select: () => c,
      collation: () => c,
      sort: () => c,
      limit: () => c,
      lean: () => {
        lean = true;
        return c;
      },
      then: (a, b) =>
        wait()
          .then(() => {
            const r = fn();
            const h = (x) =>
              x &&
              (lean ? structuredClone(x.toObject ? x : JSON.parse(JSON.stringify(x))) : M.hydrate({ ...x }));
            const cp = (x) => x && M.hydrate(M.hydrate(x).toObject());
            return many
              ? r.map((x) => (lean ? M.hydrate(x).toObject() : cp(x)))
              : r
                ? lean
                  ? M.hydrate(r).toObject()
                  : cp(r)
                : null;
          })
          .then(a, b)
    };
    return c;
  };
  M.findOne = (x) => q(() => rows.find((o) => match(o, x)));
  M.find = (x) => q(() => rows.filter((o) => match(o, x)), true);
  M.exists = (x) => q(() => rows.find((o) => match(o, x)));
  M.create = async (x) => {
    await wait();
    const d = new M(x);
    const e = d.validateSync();
    if (e) throw e;
    const o = d.toObject();
    for (const u of uniq)
      if (rows.some((r) => r[u] === o[u])) throw Object.assign(Error('dup ' + u), { code: 11000 });
    if (n === 'User' && rows.some((r) => r.email.toLowerCase() === o.email.toLowerCase()))
      throw Object.assign(Error('dup email'), { code: 11000 });
    rows.push(o);
    return M.hydrate(d.toObject());
  };
  const upd = (o, u) => {
    for (const [k, x] of Object.entries(u.$set || {})) {
      if (!M.schema.path(k) && M.schema.pathType(k) !== 'nested')
        throw Error(n + ' campo fora do schema: ' + k);
      setp(o, k, x);
    }
  };
  M.updateOne = async (x, u) => {
    await wait();
    const o = rows.find((r) => match(r, x));
    if (o) upd(o, u);
    return { modifiedCount: o ? 1 : 0 };
  };
  M.findOneAndUpdate = (x, u) => {
    let hidden = [];
    const run = async () => {
      await wait();
      const o = rows.find((r) => match(r, x));
      if (!o) return null;
      upd(o, u);
      const copy = M.hydrate(o).toObject();
      for (const field of hidden) delete copy[field];
      return M.hydrate(copy);
    };
    const chain = {
      // Só o formato '-campo' (excluir) importa aqui.
      select: (f) => {
        hidden = f
          .split(' ')
          .filter((n) => n[0] === '-')
          .map((n) => n.slice(1));
        return chain;
      },
      then: (ok, fail) => run().then(ok, fail)
    };
    return chain;
  };
  M.deleteOne = async (x) => {
    await wait();
    const i = rows.findIndex((r) => match(r, x));
    if (i >= 0) rows.splice(i, 1);
  };
}
const { Payment, PreApproval } = require('mercadopago');
const mpx = { pays: {}, calls: [], card: 'approved', detail: '', pre: 'ok', net: false, seq: 1000 };
const { Invoice } = require('mercadopago');
mpx.inv = {};
Invoice.prototype.get = async ({ id }) => mpx.inv[id];
Payment.prototype.create = async ({ body, requestOptions }) => {
  mpx.calls.push({ t: 'pay', body, requestOptions });
  if (mpx.net) throw Error('timeout');
  const pix = body.payment_method_id === 'pix';
  const id = ++mpx.seq;
  return (mpx.pays[id] = {
    id,
    status: pix ? 'pending' : mpx.card,
    status_detail: mpx.detail,
    transaction_amount: body.transaction_amount,
    external_reference: body.external_reference,
    date_created: new Date().toISOString(),
    date_approved: pix || mpx.card !== 'approved' ? null : new Date().toISOString(),
    ...(pix
      ? {
          point_of_interaction: {
            transaction_data: { qr_code: '00020126PIX-SIMULADO-' + id, qr_code_base64: 'x' }
          }
        }
      : {})
  });
};
Payment.prototype.get = async ({ id }) => {
  if (!mpx.pays[id]) throw Object.assign(Error('nf'), { status: 404 });
  return { ...mpx.pays[id] };
};
PreApproval.prototype.create = async ({ body }) => {
  mpx.calls.push({ t: 'pre', body });
  if (mpx.pre !== 'ok') throw Error('pre falhou');
  return { id: 'pre' + ++mpx.seq, payer_id: 77 };
};
PreApproval.prototype.update = async (a) => {
  mpx.calls.push({ t: 'upd', a });
  return {};
};
const mp = require('../../services/mercadopago');
mp.validateWebhookSignature = () => {};
const mails = [];
require('../../services/mailer').sendMail = async (m) => {
  mails.push(m);
};
const express = require('express');
const app = express();
let ipn = 0;
app.set('trust proxy', true);
app.use((q, s, n) => {
  q.headers['x-forwarded-for'] = '10.0.' + (++ipn >> 8) + '.' + (ipn & 255);
  n();
});
app.use(require('cors')());
app.use(express.json());
app.use('/api', require('../../routes/api'));
const start = () =>
  new Promise((ok) => {
    const s = app.listen(0, '127.0.0.1', () =>
      ok({
        url: `http://127.0.0.1:${s.address().port}/api`,
        close: () => {
          s.closeAllConnections();
          s.close();
        }
      })
    );
  });
module.exports = { app, db, mpx, mails, mp, start };
