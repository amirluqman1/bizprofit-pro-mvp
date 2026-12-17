-- =====================================================================
-- Fasa 45 (Payroll A3): advance ANSURAN (bayar balik berperingkat)
--
-- Sebelum ini: seluruh baki advance ditolak sekali gus pada gaji dibayar seterusnya (sampai had gaji kasar).
-- Kini: setiap advance boleh dipecah kepada N slip. Lalai N = 1 (sama seperti dahulu, jadi advance lama tak berubah).
--
-- Apa berubah:
--   1. salary_advances: `installments` (1-60), `per_slip` (RM setiap slip; NULL = seluruh baki sekali gus), `plan_log` (jsonb,
--      rekod perubahan ansuran, hanya ditambah oleh fungsi). Bahagi sama rata: per_slip = amaun / N dibundar KE ATAS ke sen,
--      jadi slip terakhir lebih kecil beberapa sen (cth. RM100 / 3 = 33.34 + 33.34 + 33.32).
--   2. advance_status(uuid[]): setiap advance + baki (FIFO: bayaran balik dikira ke advance paling lama dahulu).
--      advance_dues(uuid[]): baki dan jumlah KENA BAYAR pada slip seterusnya setiap pekerja (jumlah min(baki advance, per_slip)).
--   3. pay_payroll(): menolak `due` (bukan seluruh baki). Had gaji kasar kekal; lebihan dibawa ke slip seterusnya. Selain itu SALINAN Fasa 44.
--   4. give_advance(..., p_installments): versi 5 argumen. Versi 4 argumen (app lama) kekal = 1 slip.
--   5. change_advance_plan(advance, per_slip): ubah RM setiap slip di tengah jalan (NULL = seluruh baki sekali gus). Direkod dalam plan_log.
--
-- Siapa boleh buat apa: beri advance dan ubah ansuran = owner / admin outlet pekerja itu sahaja, pakej Pro/Business sahaja
--   (sama seperti give_advance). Manager/staff ditolak. Baca advance/baki ikut polisi sedia ada (security invoker).
--   Tiada jadual baharu (asingkan_outlet Fasa 36 tak terkesan); syarikat lain tak boleh nampak atau ubah.
-- Kes tepi: slip dengan gaji kasar < ansuran: tolak setakat gaji kasar, lebihan kekal sebagai baki; advance dibatalkan
--   (padam transaksi, Fasa 9) masih berfungsi; advance yang sudah selesai tak boleh diubah ansurannya.
-- =====================================================================
begin;

alter table public.salary_advances
  add column installments int not null default 1 constraint salary_advances_installments_check check (installments between 1 and 60),
  add column per_slip numeric(12,2) constraint salary_advances_per_slip_check check (per_slip is null or per_slip > 0),
  add column plan_log jsonb not null default '[]'::jsonb constraint salary_advances_plan_log_check check (jsonb_typeof(plan_log) = 'array');

-- Status setiap advance: baki (FIFO) dan ansuran. Jumlah ditolak dalam gaji DIBAYAR dikira ke advance paling lama dahulu.
create function public.advance_status(p_employees uuid[])
returns table (advance_id uuid, employee_id uuid, amount numeric, per_slip numeric, left_amt numeric, installments int, advance_date date, note text)
language sql stable security invoker set search_path = '' as $$
  with ded as (
    select p.employee_id, sum(p.advance_deduction) as tot
    from public.payroll p
    where p.status = 'dibayar' and p.employee_id = any (p_employees)
    group by p.employee_id
  ), adv as (
    select a.id, a.employee_id, a.amount, a.per_slip, a.installments, a.advance_date, a.note,
           coalesce(sum(a.amount) over (partition by a.employee_id order by a.advance_date, a.created_at, a.id
                                        rows between unbounded preceding and 1 preceding), 0) as before_amt
    from public.salary_advances a
    where a.employee_id = any (p_employees)
  )
  select adv.id, adv.employee_id, adv.amount, adv.per_slip,
         adv.amount - least(adv.amount, greatest(0, coalesce(d.tot, 0) - adv.before_amt)),
         adv.installments, adv.advance_date, adv.note
  from adv left join ded d on d.employee_id = adv.employee_id
$$;
revoke execute on function public.advance_status(uuid[]) from public, anon;
grant execute on function public.advance_status(uuid[]) to authenticated;

-- Baki dan jumlah kena bayar pada slip seterusnya (satu baris setiap pekerja yang diminta).
create function public.advance_dues(p_employees uuid[])
returns table (employee_id uuid, balance numeric, due numeric)
language sql stable security invoker set search_path = '' as $$
  select e.id,
         coalesce(sum(s.left_amt), 0),
         coalesce(sum(case when s.left_amt <= 0 then 0
                           when s.per_slip is null then s.left_amt
                           else least(s.left_amt, s.per_slip) end), 0)
  from (select distinct unnest(p_employees) as id) e
  left join public.advance_status(p_employees) s on s.employee_id = e.id
  group by e.id
$$;
revoke execute on function public.advance_dues(uuid[]) from public, anon;
grant execute on function public.advance_dues(uuid[]) to authenticated;

-- Beri advance dengan ansuran (5 argumen). Badan = Fasa 20 + ansuran.
create function public.give_advance(p_employee uuid, p_amount numeric, p_payment_method text, p_note text, p_installments int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  emp public.employees;
  tx bigint;
  adv uuid;
  per numeric;
begin
  if public.current_plan() = 'free' then raise exception 'Advance gaji ialah ciri pakej Pro. Naik taraf untuk guna.'; end if;
  if not public.can_pay_employee(p_employee) then raise exception 'Hanya owner atau admin boleh beri advance gaji.'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Jumlah advance mesti lebih dari RM 0'; end if;
  if p_installments is null or p_installments not between 1 and 60 then raise exception 'Bilangan slip bayar balik mesti 1 hingga 60'; end if;
  select * into emp from public.employees where id = p_employee;
  if not emp.active then raise exception 'Pekerja ini tidak aktif'; end if;
  -- bahagi sama rata, bundar KE ATAS ke sen (slip terakhir menampung baki)
  per := case when p_installments > 1 then ceil(round(p_amount, 2) * 100 / p_installments) / 100 end;

  insert into public.transactions (business_id, transaction_date, type, category, amount, description, payment_method, outlet_id, created_by)
  values (emp.business_id, (now() at time zone 'Asia/Kuala_Lumpur')::date, 'Out', 'Staff Wages', round(p_amount, 2),
          'Advance gaji ' || emp.name || coalesce(' · ' || nullif(trim(p_note), ''), ''), p_payment_method, emp.outlet_id, auth.uid())
  returning id into tx;

  insert into public.salary_advances (business_id, employee_id, amount, payment_method, note, transaction_id, created_by, installments, per_slip)
  values (emp.business_id, p_employee, round(p_amount, 2), p_payment_method, nullif(trim(p_note), ''), tx, auth.uid(), p_installments, per)
  returning id into adv;
  return adv;
end $$;
revoke execute on function public.give_advance(uuid, numeric, text, text, int) from public, anon;
grant execute on function public.give_advance(uuid, numeric, text, text, int) to authenticated;

-- Versi 4 argumen (app lama dalam cache) kekal berfungsi: 1 slip = seluruh baki sekali gus, macam dahulu.
create or replace function public.give_advance(p_employee uuid, p_amount numeric, p_payment_method text, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
begin
  return public.give_advance(p_employee, p_amount, p_payment_method, p_note, 1);
end $$;

-- Ubah ansuran di tengah jalan: RM setiap slip (NULL = seluruh baki sekali gus). Direkod dalam plan_log.
create function public.change_advance_plan(p_advance uuid, p_per_slip numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  a public.salary_advances;
  sisa numeric;
begin
  select * into a from public.salary_advances where id = p_advance for update;
  if not found then raise exception 'Advance tidak dijumpai'; end if;
  if public.current_plan() = 'free' then raise exception 'Advance gaji ialah ciri pakej Pro. Naik taraf untuk guna.'; end if;
  if not public.can_pay_employee(a.employee_id) then raise exception 'Hanya owner atau admin boleh ubah ansuran advance.'; end if;
  if p_per_slip is not null and (p_per_slip <= 0 or p_per_slip <> round(p_per_slip, 2) or p_per_slip > 1000000) then
    raise exception 'Jumlah setiap slip tidak sah';
  end if;
  select s.left_amt into sisa from public.advance_status(array[a.employee_id]) s where s.advance_id = p_advance;
  if coalesce(sisa, 0) <= 0 then raise exception 'Advance ini sudah selesai dibayar balik'; end if;
  update public.salary_advances
    set per_slip = p_per_slip,
        plan_log = plan_log || jsonb_build_array(jsonb_build_object('at', now(), 'by', auth.uid(), 'from', a.per_slip, 'to', p_per_slip))
    where id = p_advance;
end $$;
revoke execute on function public.change_advance_plan(uuid, numeric) from public, anon;
grant execute on function public.change_advance_plan(uuid, numeric) to authenticated;

-- pay_payroll: salinan Fasa 44, hanya baris advance ditukar (tolak `due`, bukan seluruh baki).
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
  -- Fasa 45: ditolak ikut ansuran (jumlah kena bayar pada slip ini), bukan seluruh baki; had = gaji kasar, lebihan dibawa ke slip seterusnya.
  adv := least(greatest(coalesce((select d.due from public.advance_dues(array[r.employee_id]) d), 0), 0), gross);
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
