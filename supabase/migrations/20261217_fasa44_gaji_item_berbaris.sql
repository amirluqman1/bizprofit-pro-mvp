-- =====================================================================
-- Fasa 44 (Payroll A1): elaun & potongan BERBARIS (bonus, komisen, elaun makan, denda...)
--
-- Apa berubah:
--   1. payroll.items (jsonb): senarai item slip, cth. [{"label":"Bonus Raya","kind":"add","amount":200}].
--      kind = 'add' (tambah, jadi sebahagian `allowance`) atau 'ded' (tolak, sebahagian `deduction`).
--      Baris `allowance` dan `deduction` KEKAL sebagai jumlah, jadi formula net_amount TIDAK berubah.
--   2. employees.pay_items (jsonb): item tetap setiap pekerja, dimasukkan ke draf slip baharu oleh app.
--   3. Pengesah `pay_items_valid()` (CHECK): array <= 20 item; setiap item hanya label (1-60 aksara),
--      kind ('add'|'ded') dan amount (> 0, <= 1,000,000, paling banyak 2 titik perpuluhan).
--   4. Pencetus `payroll_items_sync`: bila slip ada item, jumlah 'add' mesti sama dengan `allowance`
--      dan jumlah 'ded' mesti sama dengan `deduction` (dalam sen). Tidak sama = ditolak (elak app lama
--      mengubah jumlah tanpa item). Slip tanpa item (lama) berfungsi seperti biasa.
--   5. pay_payroll(): "Tulis sebab elaun atau potongan sebelum bayar" kini dipenuhi oleh nama item.
--      Slip tanpa item masih perlu nota. SEMUA semakan lain dalam fungsi tidak disentuh.
--
-- Siapa boleh buat apa: TIADA polisi baharu. Item ialah lajur pada payroll / employees, jadi ikut
--   polisi sedia ada: slip dibayar dikunci, hanya Pro/Business boleh ubah slip, owner/admin sahaja
--   boleh bayar, manager simpan draf, staff tiada akses, syarikat lain tak nampak (tenant_isolation).
--   Tiada jadual baharu, jadi asingkan_outlet (Fasa 36) tak terkesan.
-- Kes tepi: slip dibuka semula (padam transaksi gaji) kekal ada item; item tidak boleh negatif/kosong.
-- =====================================================================
begin;

create function public.pay_items_valid(p jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare x jsonb; k text; amt numeric;
begin
  if p is null or jsonb_typeof(p) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p) > 20 then return false; end if;
  for x in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(x) is distinct from 'object' then return false; end if;
    for k in select jsonb_object_keys(x) loop
      if k not in ('label', 'kind', 'amount') then return false; end if;
    end loop;
    if jsonb_typeof(x->'label') is distinct from 'string'
       or length(btrim(x->>'label')) not between 1 and 60 then return false; end if;
    if jsonb_typeof(x->'kind') is distinct from 'string' or (x->>'kind') not in ('add', 'ded') then return false; end if;
    if jsonb_typeof(x->'amount') is distinct from 'number' then return false; end if;
    amt := (x->>'amount')::numeric;
    if amt <= 0 or amt > 1000000 or amt <> round(amt, 2) then return false; end if;
  end loop;
  return true;
end $$;
revoke execute on function public.pay_items_valid(jsonb) from public, anon;
grant execute on function public.pay_items_valid(jsonb) to authenticated;

alter table public.payroll
  add column items jsonb not null default '[]'::jsonb,
  add constraint payroll_items_check check (public.pay_items_valid(items));
alter table public.employees
  add column pay_items jsonb not null default '[]'::jsonb,
  add constraint employees_pay_items_check check (public.pay_items_valid(pay_items));

create function public.payroll_items_sync() returns trigger language plpgsql set search_path = '' as $$
declare tambah numeric; tolak numeric;
begin
  -- Pencetus berjalan SEBELUM CHECK: item tak sah dibiarkan kepada CHECK (mesej biasa), bukan ralat teknikal di sini.
  if not public.pay_items_valid(new.items) then return new; end if;
  if jsonb_array_length(new.items) = 0 then return new; end if;
  select coalesce(sum(case when x->>'kind' = 'add' then round((x->>'amount')::numeric * 100) end), 0),
         coalesce(sum(case when x->>'kind' = 'ded' then round((x->>'amount')::numeric * 100) end), 0)
    into tambah, tolak from jsonb_array_elements(new.items) x;
  if tambah <> round(new.allowance * 100) or tolak <> round(new.deduction * 100) then
    raise exception 'Jumlah elaun/potongan tidak sama dengan senarai item. Muat semula app dan simpan semula slip.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger trg_payroll_items before insert or update on public.payroll
  for each row execute function public.payroll_items_sync();

-- pay_payroll: salinan TEPAT Fasa 20, hanya syarat "sebab" ditukar (item bernama = sebab).
create or replace function public.pay_payroll(p_payroll uuid, p_payment_method text, p_expected_net numeric)
returns bigint language plpgsql security invoker set search_path = '' as $$
declare
  r public.payroll;
  emp public.employees;
  c record;
  tx bigint;
  sen_kasar bigint;
  sen_absen bigint;
  gross numeric;
  adv numeric;
  berubah text := 'Angka gaji sudah berubah sejak dikira (%s). Muat semula halaman Gaji dan semak semula sebelum bayar.';
begin
  select * into r from public.payroll where id = p_payroll for update;
  if not found then raise exception 'Slip gaji tidak dijumpai'; end if;
  if r.status <> 'draf' then raise exception 'Gaji ini sudah dibayar'; end if;
  if not public.can_pay_employee(r.employee_id) then
    raise exception 'Hanya owner atau admin boleh bayar gaji. Manager boleh simpan draf untuk dibayar oleh owner/admin.';
  end if;
  select * into emp from public.employees where id = r.employee_id;

  -- Kiraan database mesti sama dengan angka dalam slip (yang dipapar kepada pembayar).
  select * into c from public.payroll_calc(r.employee_id, r.period_start, r.period_end);
  if c.open_days = 0 then raise exception 'Semua hari dalam tempoh ini sudah dibayar. Muat semula halaman Gaji.'; end if;
  if c.pay_type <> r.pay_type or c.rate <> r.rate or c.ot_rate <> r.ot_rate then
    raise exception using message = format(berubah, 'jenis atau kadar gaji');
  end if;
  if r.open_days is distinct from c.open_days then raise exception using message = format(berubah, 'hari belum dibayar'); end if;
  if c.days_worked <> r.days_worked or c.ot_hours <> r.ot_hours or c.absent_days <> r.absent_days then
    raise exception using message = format(berubah, 'kehadiran atau OT');
  end if;
  if c.base_sen <> round(r.base_amount * 100) or c.ot_sen <> round(r.ot_amount * 100) then
    raise exception using message = format(berubah, 'gaji asas atau OT');
  end if;
  -- Potongan tidak hadir tidak boleh jadikan gaji negatif (sama dengan recalc() di app).
  sen_kasar := c.base_sen + c.ot_sen + round(r.allowance * 100) - round(r.deduction * 100);
  sen_absen := least(c.absent_full_sen, greatest(sen_kasar, 0));
  if sen_absen <> round(r.absent_deduction * 100) then raise exception using message = format(berubah, 'potongan tidak hadir'); end if;

  if (r.allowance > 0 or r.deduction > 0) and jsonb_array_length(r.items) = 0 and nullif(trim(coalesce(r.note, '')), '') is null then
    raise exception 'Tulis sebab elaun atau potongan sebelum bayar.';
  end if;

  gross := greatest(r.base_amount + r.ot_amount + r.allowance - r.deduction - r.absent_deduction, 0);
  adv := least(greatest(public.advance_balance(r.employee_id), 0), gross);
  update public.payroll set advance_deduction = adv where id = p_payroll returning * into r;
  if p_expected_net is null or r.net_amount <> p_expected_net then
    raise exception 'Jumlah gaji berubah: RM % (dipapar RM %), mungkin ada advance baru. Muat semula halaman Gaji.',
      to_char(r.net_amount, 'FM999999990.00'), coalesce(to_char(p_expected_net, 'FM999999990.00'), '-');
  end if;
  if r.net_amount <= 0 and adv <= 0 then raise exception 'Jumlah gaji RM 0, tiada apa untuk dibayar'; end if;

  if r.net_amount > 0 then
    insert into public.transactions (transaction_date, type, category, amount, description, payment_method, outlet_id)
    values ((now() at time zone 'Asia/Kuala_Lumpur')::date, 'Out', 'Staff Wages', r.net_amount,
            format('Gaji %s (%s – %s)', emp.name, to_char(r.period_start, 'DD/MM'), to_char(r.period_end, 'DD/MM/YYYY')),
            p_payment_method, emp.outlet_id)
    returning id into tx;
  end if;

  perform set_config('bizprofit.bayar', p_payroll::text, true);   -- izin trigger: bayaran melalui fungsi ini
  update public.payroll set status = 'dibayar', paid_at = now(), transaction_id = tx where id = p_payroll;
  perform set_config('bizprofit.bayar', '', true);
  return tx;   -- null jika gaji ditampung sepenuhnya oleh advance
end $$;
revoke execute on function public.pay_payroll(uuid, text, numeric) from public, anon;
grant execute on function public.pay_payroll(uuid, text, numeric) to authenticated;

commit;
