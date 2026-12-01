-- =====================================================================
-- BizProfit Pro · Fasa 35: Butang diskaun tetap (preset) di skrin bayar POS
--
-- Permintaan pengguna (1 Dis): diskaun yang kerap diberi (cth. "Diskaun student -RM2")
-- jangan perlu ditaip + sebab setiap kali. Peniaga tetapkan sendiri senarai butang
-- (nama, RM atau %, nilai), BUKAN tetap sama untuk semua kedai.
--
-- Apa berubah:
--   1. pos_settings: lajur discount_presets (jsonb, senarai butang, maks 10 setiap outlet).
--      Setiap butang: {"name": "Student", "type": "rm" | "peratus", "value": 2}
--        * name 1-40 aksara (jadi SEBAB diskaun bila ditekan, jadi tak perlu ditaip)
--        * type 'rm' (nilai > 0) atau 'peratus' (nilai > 0 dan <= 100)
--   2. Siapa boleh buat apa: TIADA polisi baru. Polisi sedia ada pos_settings terpakai:
--      baca = semua staf POS outlet itu; tambah/ubah = owner/admin outlet sahaja.
--
-- Tidak berubah (sengaja): pos_pay_order() masih sahkan diskaun (> 0, < subtotal, sebab wajib)
-- dan rekod siapa yang beri. Butang hanya ISI borang diskaun di tablet; database tidak percaya
-- butang, jadi staf tak boleh melepasi peraturan sedia ada dengan menipu senarai ini.
--
-- Seluruh skrip satu transaksi: kalau satu langkah gagal, tiada apa berubah.
-- =====================================================================
begin;

-- 1. Pemeriksa bentuk senarai (dalaman: hanya untuk kekangan di bawah) ---------
create or replace function public.pos_discount_presets_ok(p jsonb)
returns boolean language sql immutable as $$
  select case
    when p is null or jsonb_typeof(p) <> 'array' then false
    when jsonb_array_length(p) > 10 then false
    else not exists (
      select 1 from jsonb_array_elements(p) e
      where not coalesce(
        case when jsonb_typeof(e) = 'object'
              and jsonb_typeof(e->'name') = 'string'
              and jsonb_typeof(e->'type') = 'string'
              and jsonb_typeof(e->'value') = 'number'
        then length(btrim(e->>'name')) between 1 and 40
             and (e->>'type') in ('rm', 'peratus')
             and (e->>'value')::numeric > 0
             and ((e->>'type') = 'rm' or (e->>'value')::numeric <= 100)
        else false end, false))
  end
$$;
revoke execute on function public.pos_discount_presets_ok(jsonb) from public, anon;
grant execute on function public.pos_discount_presets_ok(jsonb) to authenticated;

-- 2. Lajur senarai butang ---------------------------------------------------
alter table public.pos_settings
  add column discount_presets jsonb not null default '[]'::jsonb,
  add constraint pos_settings_discount_presets_ok check (public.pos_discount_presets_ok(discount_presets));

commit;
