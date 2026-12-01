-- ============================================================================
-- PRODUMAR — ANIMAIS: ALERTA DE VACINAS (brucelose e as anuais)
-- ============================================================================
-- Execute no SQL Editor do Supabase (Painel → Editor SQL → Nova consulta →
-- cole tudo → Executar). PODE RODAR DE NOVO sem estragar nada.
--
-- Rodar depois da 145 (desmame).
-- ============================================================================
-- Por que:
--
--   O dono pediu, no mesmo molde do alerta de desmame:
--     • BRUCELOSE — fêmeas bovinas de 3 a 8 meses que ainda não tomaram;
--     • CLOSTRIDIOSE, RAIVA e LEPTOSPIROSE — anuais: avisa quando a vacina
--       do ano está para vencer (15 dias antes), já venceu, ou nunca foi dada.
--
--   A view v_animal_vacina_alerta devolve uma linha por animal e vacina que
--   precisa ser dada. A tela lista; o sino do topo só conta.
--   A vacina é achada pelo NOME no cadastro (brucel..., clostrid..., raiva,
--   lepto...), só as de bovino. Se a leptospirose não estiver cadastrada,
--   entra aqui (anual, 12 meses).
--
-- Nada é apagado.
-- ============================================================================

-- ── leptospirose no cadastro de vacinas de bovino ───────────────────────────
insert into public.animal_vaccines (name, species, recurrence_months)
select 'leptospirose', 'bovino', 12
where not exists (
  select 1
  from public.animal_vaccines v
  where v.species = 'bovino'
    and translate(lower(v.name), 'áàâãéêíóôõúç', 'aaaaeeiooouc') like '%lepto%'
);

-- ── a view do alerta ────────────────────────────────────────────────────────
create or replace view public.v_animal_vacina_alerta
with (security_invoker = on) as
with vac as (
  -- as vacinas de bovino que o alerta acompanha, pelo nome
  select v.id, t.tipo
  from public.animal_vaccines v
  cross join lateral (
    select translate(lower(v.name), 'áàâãéêíóôõúç', 'aaaaeeiooouc') as n
  ) x
  cross join lateral (
    select case
      when x.n like '%brucel%'   then 'brucelose'
      when x.n like '%clostrid%' then 'clostridiose'
      when x.n like '%raiva%'    then 'raiva'
      when x.n like '%lepto%'    then 'leptospirose'
    end as tipo
  ) t
  where v.species = 'bovino' and t.tipo is not null
),
gado as (
  -- o rebanho bovino de hoje, com a idade em meses cheios
  select
    a.id,
    a.sex,
    case
      when a.birth_date is null then null
      else (extract(year  from age(current_date, a.birth_date)) * 12
          + extract(month from age(current_date, a.birth_date)))::int
    end as idade
  from public.animals a
  where a.active = true and a.species = 'bovino'
),
ultima as (
  -- a última dose de cada vacina em cada animal
  select x.animal_id, vac.tipo, max(x.applied_at) as ultima
  from public.animal_vaccinations x
  join vac on vac.id = x.vaccine_id
  group by x.animal_id, vac.tipo
)
-- BRUCELOSE: fêmea de 3 a 8 meses que nunca tomou
select
  g.id          as animal_id,
  'brucelose'   as vacina,
  null::date    as ultima,
  null::date    as vence_em
from gado g
where g.sex = 'femea'
  and g.idade between 3 and 8
  and not exists (
    select 1 from ultima u where u.animal_id = g.id and u.tipo = 'brucelose'
  )
union all
-- ANUAIS: a partir de 3 meses (sem data de nascimento conta como adulto);
-- nunca tomou, ou a dose do ano vence em até 15 dias / já venceu
select
  g.id,
  t.tipo,
  u.ultima,
  (u.ultima + interval '12 months')::date
from gado g
cross join (values ('clostridiose'), ('raiva'), ('leptospirose')) as t(tipo)
left join ultima u on u.animal_id = g.id and u.tipo = t.tipo
where (g.idade is null or g.idade >= 3)
  and (u.ultima is null or (u.ultima + interval '12 months')::date <= current_date + 15);

comment on view public.v_animal_vacina_alerta is
  'Alerta de vacinas: brucelose (fêmeas de 3 a 8 meses) e as anuais clostridiose, raiva e leptospirose.';

grant select on public.v_animal_vacina_alerta to authenticated;
