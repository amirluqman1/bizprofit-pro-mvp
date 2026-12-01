#!/bin/bash
# Bina DB ujian tempatan "t" dari base.sql + SEMUA supabase/migrations/*.sql, berhenti pada ralat pertama. Jalankan sebagai root.
#   bash supabase/tests/harness/run.sh                 # bina
#   su postgres -c "/usr/lib/postgresql/16/bin/psql -h /var/tmp -p 54334 -X -q -d t" < supabase/tests/20261201_fasa33_ujian.sql   # ujian (hasil keluar sebagai ralat "HASIL UJIAN")
# Sahkan harness dahulu: ujian Fasa 30/31/32 mesti "0 gagal". Ujian mutasi: ganti fungsi dengan versi rosak (create or replace), jalankan ujian, mesti gagal.
B=${PGBIN:-/usr/lib/postgresql/16/bin}; D=${PGDATA_DIR:-/var/tmp/pgharness}; HERE=$(cd "$(dirname "$0")" && pwd); MIG=$HERE/../../migrations
if [ ! -d $D ]; then mkdir -p $D && chown postgres $D && su postgres -c "$B/initdb -D $D -A trust >/dev/null" && su postgres -c "$B/pg_ctl -D $D -o '-p 54334 -k /var/tmp -c listen_addresses=' -l /var/tmp/pgharness.log -w start" >/dev/null; fi
P="su postgres -c \"$B/psql -h /var/tmp -p 54334 -X -q -v ON_ERROR_STOP=1 -d t\""
su postgres -c "$B/dropdb -h /var/tmp -p 54334 --if-exists t"; su postgres -c "$B/createdb -h /var/tmp -p 54334 t"
eval $P < $HERE/base.sql || { echo "GAGAL base.sql"; exit 1; }
for f in $MIG/*.sql; do
  out=$(eval $P < $f 2>&1) || { echo "GAGAL: $(basename $f)"; echo "$out" | grep -E "ERROR|LINE|DETAIL|HINT" | head -6; exit 1; }
done
echo "SEMUA MIGRATION BERJAYA"
