// Ujian kiraan rawak POS: jumlah bil di TABLET (pos/js/calc.js, kod sebenar) lawan DATABASE (pos_pay_order) untuk ribuan bil rawak.
// Offline, bayar ditolak oleh database kalau jumlah resit tablet tak sama (Fasa 33), jadi satu sen beza = jualan tersangkut di kedai.
// Mencakup: harga asas / pilihan harga penuh, add-on berbayar (modifier), kuantiti, diskaun RM dan %, bundaran separuh ke atas,
// harga perangkap float (cth. 1.15), bil RM0, diskaun terlalu besar/kecil/lebih 100%, duit diterima (baki) dan duit tak cukup.
// Peraturan banding: kedua-dua terima -> jumlah, diskaun, nilai diskaun dihantar dan baki mesti SAMA; tablet terima tapi database tolak
// = GAGAL (jualan tersangkut); tablet tolak tapi database terima = GAGAL (tablet lebih ketat tanpa sebab); kedua-dua tolak = OK.
// Sediakan (dari root repo):
//   bash supabase/tests/harness/run.sh                     # DB tempatan "t" (perlu root; Postgres 16)
//   python3 -m http.server 8765 &                          # hidangkan repo
//   SB_JS tak diperlukan; Playwright global: NODE_PATH=$(npm root -g) node tests/pos-calc-random.test.js
// Pilihan env: N (bilangan bil, lalai 1500), SEED, PSQL (lalai: su postgres, socket /var/tmp port 54334 DB t), BASE.
// Ujian mutasi: ubah calc.js (cth. `Math.round` -> `Math.floor` dalam sen()) mesti menyebabkan ujian ini GAGAL.
const { chromium } = require('playwright');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const BASE = process.env.BASE || 'http://localhost:8765';
const N = Number(process.env.N || 1500), SEED = Number(process.env.SEED || 20261201);
const PSQL = process.env.PSQL || `su postgres -c "/usr/lib/postgresql/16/bin/psql -h /var/tmp -p 54334 -X -q -v ON_ERROR_STOP=1 -d t"`;

// ---------- penjana rawak (deterministik) ----------
let s = SEED >>> 0;
const rnd = () => { s |= 0; s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = arr => arr[ri(0, arr.length - 1)];
const TRAP = [7, 14, 28, 29, 57, 115, 116, 129, 135, 145, 155, 285, 295, 335, 345, 445, 455, 565, 575, 665, 675, 785, 795, 905, 915, 1005, 1015];
const priceCents = () => { const r = rnd(); return r < .04 ? 0 : r < .30 ? ri(10, 5000) : r < .55 ? ri(2, 1000) * 5 : r < .75 ? pick(TRAP) : r < .93 ? ri(100, 3500) : ri(9995, 99999); };
const NICE_PCT = [1, 5, 25, 50, 125, 250, 500, 750, 1000, 1250, 1500, 1750, 2000, 2250, 3333, 3750, 5000, 6667, 7777, 9999, 10000, 10001, 0];   // 1/100 %
const money = c => c / 100;

const cases = [];
const sql = { menus: [], variants: [], groups: [], options: [], links: [] };
const BIZ = crypto.randomUUID(), OUT = crypto.randomUUID(), USR = crypto.randomUUID();
for (let id = 1; id <= N; id++) {
  const lines = [], nLines = ri(1, 6);
  for (let k = 0; k < nLines; k++) {
    const menu = crypto.randomUUID(), useVariant = rnd() < .3, nMods = rnd() < .45 ? 0 : ri(1, 4), qty = rnd() < .85 ? ri(1, 12) : ri(13, 99);
    let base = priceCents(), variant = null;
    sql.menus.push([menu, `m${id}_${k}`, money(base)]);
    if (useVariant) {
      variant = crypto.randomUUID(); base = Math.max(1, priceCents());                 // pilihan harga penuh mesti > 0
      sql.variants.push([variant, menu, `v${id}_${k}`, money(base)]);
    }
    const opts = [], mods = [];
    if (nMods) {
      const g = crypto.randomUUID(); sql.groups.push([g, `g${id}_${k}`]); sql.links.push([menu, g]);
      for (let j = 0; j < nMods; j++) { const o = crypto.randomUUID(), pc = rnd() < .15 ? 0 : rnd() < .5 ? pick(TRAP) : ri(5, 800); sql.options.push([o, g, `o${j}`, money(pc)]); opts.push(o); mods.push({ price: money(pc) }); }
    }
    lines.push({ menu, variant, opts, qty, price: money(base), mods });
  }
  const dr = rnd(), subC = lines.reduce((a, l) => a + Math.round(l.price * 100 + l.mods.reduce((x, m) => x + Math.round(m.price * 100), 0)) * l.qty, 0);
  let dtype = null, dinput = null;
  if (dr >= .35) {
    if (dr < .60) {                                                                    // RM
      dtype = 'rm'; const q = rnd();
      const c = q < .1 ? subC : q < .2 ? subC - 1 : q < .3 ? 1 : q < .35 ? 0 : ri(1, Math.max(1, Math.floor(subC * 1.1)));
      dinput = rnd() < .04 ? (c / 100 + 0.001).toFixed(3) : String(c / 100);
    } else {                                                                           // peratus (1/100 %)
      dtype = 'peratus'; const q = rnd();
      let v;
      if (q < .30) for (let tries = 0; tries < 400 && v === undefined; tries++) { const cand = ri(1, 9999); if ((subC * cand) % 10000 === 5000) v = cand; }   // sengaja cari separuh sen tepat
      if (v === undefined) v = q < .45 ? pick(NICE_PCT) : q < .55 ? ri(1, 30) : ri(1, 10100);
      dinput = rnd() < .04 ? (v / 100 + 0.001).toFixed(3) : String(v / 100);
    }
    if (rnd() < .02) dinput = '';                                                      // belum diisi
  }
  const cashMode = rnd(); const cash = cashMode < .55 ? null : { mode: cashMode < .93 ? 'extra' : 'short', extra: ri(0, 5000) };
  cases.push({ id, order: crypto.randomUUID(), lines, dtype, dinput, cash });
}

(async () => {
  // ---------- 1) tablet: kod sebenar calc.js dalam pelayar ----------
  const browser = await chromium.launch(); const page = await browser.newPage();
  await page.goto(BASE + '/pos/uji-printer.html');
  const tablet = await page.evaluate(async cs => {
    const C = await import('/pos/js/calc.js');
    return cs.map(c => {
      const lines = c.lines.map(l => ({ price: l.price, mods: l.mods, qty: l.qty }));
      const subSen = C.subtotalSen(lines);
      const dc = c.dtype ? C.discountSen(c.dtype, C.discountUnits(c.dinput), subSen) : { sen: 0, err: '' };
      const totalSen = subSen - dc.sen;
      const arg = c.dtype ? C.discountArg(c.dinput) : null;
      let cashVal = null, cashSen = null;
      if (c.cash) { cashVal = (c.cash.mode === 'extra' ? totalSen + c.cash.extra : Math.max(0, totalSen - 1)) / 100; cashSen = Math.round(cashVal * 100); }
      const ok = subSen > 0 && dc.err === '' && (cashSen == null || cashSen >= totalSen);
      return { ok, subSen, discSen: dc.sen, totalSen, arg, cashVal, change: cashSen == null ? null : (cashSen - totalSen) / 100, err: dc.err };
    });
  }, cases);
  await browser.close();

  // ---------- 2) database: pos_pay_order sebenar ----------
  const dbCases = cases.map((c, i) => ({ id: c.id, order: c.order, dtype: c.dtype, dvalue: c.dtype ? tablet[i].arg : null, cash: tablet[i].cashVal,
    lines: c.lines.map(l => ({ menu: l.menu, variant: l.variant || '', qty: l.qty, opts: l.opts })) }));
  const claims = `{"sub":"${USR}","role":"authenticated"}`;
  const script = `begin;
create table zz_cmp (id int primary key, ok boolean, sub numeric, disc numeric, disc_value numeric, total numeric, change numeric, err text);
grant all on zz_cmp to authenticated;
insert into auth.users (id, email, aud, role) values ('${USR}', 'uji-calc@example.com', 'authenticated', 'authenticated');
insert into public.businesses (id, name, plan, trial_ends_at) values ('${BIZ}', 'UJI CALC', 'business', null);
insert into public.outlets (id, business_id, name) values ('${OUT}', '${BIZ}', 'UJI CALC 1');
insert into public.staff_profiles (user_id, business_id, outlet_id, role) values ('${USR}', '${BIZ}', '${OUT}', 'admin');
insert into public.payment_methods (business_id, name) values ('${BIZ}', 'Tunai');
insert into public.menu_items (id, business_id, outlet_id, name, selling_price) values
${sql.menus.map(m => `('${m[0]}','${BIZ}','${OUT}','${m[1]}',${m[2]})`).join(',\n')};
${sql.variants.length ? `insert into public.menu_variants (id, business_id, menu_item_id, name, price) values\n${sql.variants.map(v => `('${v[0]}','${BIZ}','${v[1]}','${v[2]}',${v[3]})`).join(',\n')};` : ''}
${sql.groups.length ? `insert into public.menu_modifier_groups (id, business_id, outlet_id, name, multi) values\n${sql.groups.map(g => `('${g[0]}','${BIZ}','${OUT}','${g[1]}',true)`).join(',\n')};
insert into public.menu_modifier_options (id, business_id, group_id, name, price) values\n${sql.options.map(o => `('${o[0]}','${BIZ}','${o[1]}','${o[2]}',${o[3]})`).join(',\n')};
insert into public.menu_modifier_links (business_id, menu_item_id, group_id) values\n${sql.links.map(l => `('${BIZ}','${l[0]}','${l[1]}')`).join(',\n')};` : ''}
analyze public.menu_items, public.menu_variants, public.menu_modifier_groups, public.menu_modifier_options, public.menu_modifier_links;   -- statistik untuk data baharu (tanpa ini pelan pertanyaan perlahan bila data banyak)
select set_config('request.jwt.claims', '${claims}', true);
set local role authenticated;
select public.pos_open_shift('${OUT}', 100);
do $do$
declare c jsonb; l jsonb; o uuid; r jsonb; v_dt text; v_dv numeric; v_cash numeric;
begin
  for c in select * from jsonb_array_elements($cases$${JSON.stringify(dbCases)}$cases$::jsonb) loop
    begin
      o := (c->>'order')::uuid;
      insert into public.pos_orders (id, outlet_id) values (o, '${OUT}');
      for l in select * from jsonb_array_elements(c->'lines') loop
        insert into public.pos_order_items (order_id, menu_item_id, qty, variant_id, modifier_ids)
        values (o, (l->>'menu')::uuid, (l->>'qty')::int, nullif(l->>'variant', '')::uuid,
                coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(l->'opts') x), '{}'));
      end loop;
      v_dt := c->>'dtype'; v_dv := (c->>'dvalue')::numeric; v_cash := (c->>'cash')::numeric;
      r := public.pos_pay_order(o, 'Tunai', v_cash, v_dt, v_dv, case when v_dt is null then null else 'uji' end);
      insert into zz_cmp values ((c->>'id')::int, true, (r->>'subtotal')::numeric, (r->>'discount')::numeric,
        (select discount_value from public.pos_orders where id = o), (r->>'total')::numeric, (r->>'change')::numeric, null);
    exception when others then
      insert into zz_cmp values ((c->>'id')::int, false, null, null, null, null, null, sqlerrm);
    end;
    if (c->>'id')::int % 25 = 0 then raise warning 'kes % pada %', c->>'id', clock_timestamp(); end if;   -- jejak (dipapar di stderr bila gagal)
  end loop;
end $do$;
reset role;
copy (select id, ok, sub, disc, disc_value, total, change, replace(coalesce(err, ''), ',', ';') from zz_cmp order by id) to stdout with csv;
rollback;`;
  const r = spawnSync('bash', ['-c', PSQL], { input: script, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) { console.error('GAGAL jalankan SQL:', (r.stderr || '').slice(0, 1500)); process.exit(2); }
  const db = new Map(r.stdout.trim().split('\n').map(line => { const [id, ok, sub, disc, dv, total, change, err] = line.split(','); return [Number(id), { ok: ok === 't', sub, disc, dv, total, change, err }]; }));

  // ---------- 3) banding ----------
  const stat = { both_ok: 0, both_reject: 0, rm: 0, peratus: 0, none: 0, variant: 0, mods: 0, cash: 0, half_cent: 0, tiny_zero: 0 };
  const bad = [];
  const eq = (dbVal, sen) => Math.round(Number(dbVal) * 100) === sen;
  cases.forEach((c, i) => {
    const t = tablet[i], d = db.get(c.id); if (!d) { bad.push({ id: c.id, why: 'tiada hasil database' }); return; }
    stat[c.dtype || 'none']++; if (c.lines.some(l => l.variant)) stat.variant++; if (c.lines.some(l => l.opts.length)) stat.mods++; if (c.cash) stat.cash++;
    if (c.dtype === 'peratus' && (2 * t.subSen * Math.round(Number(c.dinput) * 100)) % 20000 === 10000) stat.half_cent++;
    if (t.ok && d.ok) {
      stat.both_ok++;
      const problems = [];
      if (!eq(d.sub, t.subSen)) problems.push(`jumlah kecil tablet ${t.subSen} db ${d.sub}`);
      if (!eq(d.disc, t.discSen)) problems.push(`diskaun tablet ${t.discSen} db ${d.disc}`);
      if (!eq(d.total, t.totalSen)) problems.push(`jumlah tablet ${t.totalSen} db ${d.total}`);
      if (t.discSen > 0 && Math.abs(Number(d.dv) - t.arg) > 1e-9) problems.push(`nilai diskaun dihantar ${t.arg} db ${d.dv}`);
      if (t.change != null && (d.change === '' || Math.round(Number(d.change) * 100) !== Math.round(t.change * 100))) problems.push(`baki tablet ${t.change} db ${d.change}`);
      if (problems.length) bad.push({ id: c.id, why: problems.join('; '), c });
    } else if (!t.ok && !d.ok) stat.both_reject++;
    else if (t.ok && !d.ok) bad.push({ id: c.id, why: `TABLET TERIMA tapi DB TOLAK: ${d.err}`, c });
    else bad.push({ id: c.id, why: `TABLET TOLAK (${t.err || (t.subSen <= 0 ? 'bil RM0' : 'duit tak cukup')}) tapi DB TERIMA (jumlah ${d.total})`, c });
  });
  console.log(`Bil rawak: ${N} (seed ${SEED}) | kedua-dua terima: ${stat.both_ok} | kedua-dua tolak: ${stat.both_reject} | beza: ${bad.length}`);
  console.log(`Liputan: tanpa diskaun ${stat.none}, RM ${stat.rm}, % ${stat.peratus} (separuh sen tepat: ${stat.half_cent}), ada pilihan harga ${stat.variant}, ada add-on ${stat.mods}, ada duit diterima ${stat.cash}`);
  if (bad.length) {
    bad.slice(0, 15).forEach(b => console.log(`  #${b.id}: ${b.why}${b.c ? `  [${b.c.dtype || '-'} ${JSON.stringify(b.c.dinput)} baris=${b.c.lines.map(l => `${l.price}x${l.qty}+[${l.mods.map(m => m.price)}]`).join(' ')}]` : ''}`));
    console.error(`GAGAL: ${bad.length} beza antara tablet dan database`); process.exit(1);
  }
  if (stat.both_ok < N * 0.5 || stat.half_cent < Math.min(20, Math.floor(N / 100))) { console.error('GAGAL: liputan terlalu rendah (penjana rosak?)'); process.exit(1); }
  console.log('SEMUA OK: tablet dan database sama untuk semua bil');
})().catch(e => { console.error('GAGAL:', e.message); process.exit(2); });
