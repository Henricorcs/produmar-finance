"use client";

import { useMemo, useState } from "react";
import { Baby, ChevronLeft, ChevronRight, FileSpreadsheet, Info, Skull } from "lucide-react";
import { cn } from "@/lib/utils";
import { SPECIES_META, speciesOf } from "./animal-shared";
import { animalNaEscolha, nomeDaEscolha, type EscolhaRaca } from "./menu-racas";
import type { AnimalBreed, AnimalSex, AnimalWithInfo } from "@/lib/types";

/** Um parto lançado — só o que o relatório precisa (animal_births). */
export interface PartoDoRelatorio {
  id: string;
  birth_date: string;
  mother_id: string;
  calf_animal_id: string | null;
  calf_sex: AnimalSex | null;
}

const MESES = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

/** O que se conta de uma raça (num mês ou no ano). */
interface Conta {
  nascidos: number;
  machos: number;
  femeas: number;
  mortes: number;
  /** O número (brinco) de cada animal que morreu, em ordem. */
  mortos: string[];
}

const zero = (): Conta => ({ nascidos: 0, machos: 0, femeas: 0, mortes: 0, mortos: [] });

/** Um acontecimento já com ano, mês e raça resolvidos. */
interface Evento {
  ano: number;
  /** 0 a 11 */
  mes: number;
  raca: string;
  tipo: "nascido" | "morte";
  sexo: AnimalSex | null;
  /** Número do animal — só na morte. */
  tag?: string;
}

/** O nome da raça do animal — ou "Bovinos sem raça" quando o cadastro não tem. */
function racaDe(a: AnimalWithInfo): string {
  return a.breed_name?.trim() || `${SPECIES_META[speciesOf(a.species)].plural} sem raça`;
}

const porNome = (a: string, b: string) =>
  a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });

/**
 * Monta os acontecimentos da escolha do menu:
 *   • NASCIDO = cada parto lançado (uma linha por cria). A raça é a da cria
 *     quando ela virou cadastro; senão, a da mãe.
 *   • MORTE = animal que saiu do rebanho com o motivo "morte", na data da saída.
 */
function montarEventos(
  partos: PartoDoRelatorio[],
  todos: AnimalWithInfo[],
  escolha: EscolhaRaca
): Evento[] {
  const porId = new Map(todos.map((a) => [a.id, a]));
  const eventos: Evento[] = [];

  for (const p of partos) {
    if (!p.birth_date) continue;
    const cria = p.calf_animal_id ? porId.get(p.calf_animal_id) : undefined;
    const ref = cria ?? porId.get(p.mother_id);
    if (!ref || !animalNaEscolha(ref, escolha)) continue;
    const [y, m] = p.birth_date.split("-").map(Number);
    eventos.push({
      ano: y,
      mes: m - 1,
      raca: racaDe(ref),
      tipo: "nascido",
      sexo: p.calf_sex ?? cria?.sex ?? null,
    });
  }

  for (const a of todos) {
    if (a.exit_reason !== "morte" || !a.exit_date) continue;
    if (!animalNaEscolha(a, escolha)) continue;
    const [y, m] = a.exit_date.split("-").map(Number);
    eventos.push({
      ano: y,
      mes: m - 1,
      raca: racaDe(a),
      tipo: "morte",
      sexo: a.sex ?? null,
      tag: a.tag,
    });
  }

  return eventos;
}

function somar(c: Conta, e: Evento) {
  if (e.tipo === "morte") {
    c.mortes++;
    if (e.tag) {
      c.mortos.push(e.tag);
      c.mortos.sort(porNome);
    }
    return;
  }
  c.nascidos++;
  if (e.sexo === "macho") c.machos++;
  else if (e.sexo === "femea") c.femeas++;
}

/** O ano em números: cada mês com as raças dele, e o total de cada raça. */
function resumirAno(eventos: Evento[], ano: number) {
  const meses = MESES.map(() => ({ total: zero(), racas: new Map<string, Conta>() }));
  const racas = new Map<string, Conta>();
  const total = zero();

  for (const e of eventos) {
    if (e.ano !== ano) continue;
    const m = meses[e.mes];
    if (!m) continue;
    somar(m.total, e);
    if (!m.racas.has(e.raca)) m.racas.set(e.raca, zero());
    somar(m.racas.get(e.raca)!, e);
    if (!racas.has(e.raca)) racas.set(e.raca, zero());
    somar(racas.get(e.raca)!, e);
    somar(total, e);
  }

  const ordenar = (mp: Map<string, Conta>) =>
    Array.from(mp.entries()).sort((a, b) => porNome(a[0], b[0]));

  return {
    meses: meses.map((m) => ({ total: m.total, racas: ordenar(m.racas) })),
    racas: ordenar(racas),
    total,
  };
}

/** Excel em português: ponto e vírgula e o BOM para os acentos saírem certos. */
function baixarPlanilha(nome: string, linhas: (string | number)[][]) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const texto = linhas.map((r) => r.map(esc).join(";")).join("\n");
  const blob = new Blob(["﻿" + texto], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: nome });
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** "3 (2 M · 1 F)" — o sexo só aparece quando foi informado. */
function sexos(c: Conta): string | null {
  if (c.machos === 0 && c.femeas === 0) return null;
  return `${c.machos} M · ${c.femeas} F`;
}

interface Props {
  partos: PartoDoRelatorio[];
  /** O rebanho inteiro, inclusive quem já saiu. */
  todos: AnimalWithInfo[];
  escolha: EscolhaRaca;
  breeds: AnimalBreed[];
}

/**
 * NASCIDOS E MORTES — mês a mês e por raça, um ano por vez. Segue o menu de
 * tipo e raça da tela; dá para baixar a planilha.
 */
export function RelatorioNascimentosMortes({ partos, todos, escolha, breeds }: Props) {
  const anoAtual = new Date().getFullYear();
  const eventos = useMemo(() => montarEventos(partos, todos, escolha), [partos, todos, escolha]);

  /** Os anos que têm alguma coisa, mais o ano de hoje. */
  const anos = useMemo(() => {
    const s = new Set<number>([anoAtual]);
    for (const e of eventos) s.add(e.ano);
    return Array.from(s).sort((a, b) => a - b);
  }, [eventos, anoAtual]);

  const [ano, setAno] = useState(anoAtual);
  const idx = anos.indexOf(ano);
  const resumo = useMemo(() => resumirAno(eventos, ano), [eventos, ano]);
  const hoje = new Date();
  const nomeEscolha = nomeDaEscolha(escolha, breeds);

  function planilha() {
    const linhas: (string | number)[][] = [
      [`Nascidos e mortes ${ano} — ${nomeEscolha}`],
      [],
      ["Mês", "Raça", "Nascidos", "Machos", "Fêmeas", "Mortes", "Nº dos que morreram"],
    ];
    resumo.meses.forEach((m, i) => {
      for (const [raca, c] of m.racas)
        linhas.push([MESES[i], raca, c.nascidos, c.machos, c.femeas, c.mortes, c.mortos.join(", ")]);
      if (m.racas.length > 1)
        linhas.push([
          `Total de ${MESES[i].toLowerCase()}`,
          "",
          m.total.nascidos,
          m.total.machos,
          m.total.femeas,
          m.total.mortes,
        ]);
    });
    linhas.push(
      [],
      ["Total do ano por raça"],
      ["Raça", "", "Nascidos", "Machos", "Fêmeas", "Mortes", "Nº dos que morreram"]
    );
    for (const [raca, c] of resumo.racas)
      linhas.push([raca, "", c.nascidos, c.machos, c.femeas, c.mortes, c.mortos.join(", ")]);
    const t = resumo.total;
    linhas.push(["TOTAL", "", t.nascidos, t.machos, t.femeas, t.mortes]);

    const nome = nomeEscolha
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^A-Za-z0-9]+/g, "_");
    baixarPlanilha(`Nascidos_e_mortes_${ano}_${nome}.csv`, linhas);
  }

  const vazio = resumo.total.nascidos === 0 && resumo.total.mortes === 0;

  return (
    <div className="space-y-3">
      {/* Ano e planilha */}
      <div className="flex items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
        <button
          type="button"
          onClick={() => idx > 0 && setAno(anos[idx - 1])}
          disabled={idx <= 0}
          aria-label="Ano anterior"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 disabled:opacity-30 dark:border-slate-700 dark:text-slate-300 active:scale-[0.97]"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <select
          value={ano}
          onChange={(e) => setAno(Number(e.target.value))}
          aria-label="Ano"
          className="h-11 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-center text-base font-bold tabular-nums text-slate-800 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-produmar-400 sm:flex-none sm:w-32"
        >
          {anos.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => idx < anos.length - 1 && setAno(anos[idx + 1])}
          disabled={idx >= anos.length - 1}
          aria-label="Próximo ano"
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 text-slate-600 disabled:opacity-30 dark:border-slate-700 dark:text-slate-300 active:scale-[0.97]"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={planilha}
          disabled={vazio}
          className="ml-auto flex h-11 items-center justify-center gap-1.5 rounded-xl border border-produmar-200 bg-white px-3 text-xs font-semibold text-produmar-700 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-produmar-400 active:scale-[0.97]"
        >
          <FileSpreadsheet className="h-4 w-4" />
          Planilha
        </button>
      </div>

      {/* Totais do ano */}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            <Baby className="h-4 w-4" />
            Nascidos em {ano}
          </p>
          <p className="mt-1 text-2xl font-black tabular-nums text-emerald-800 dark:text-emerald-300">
            {resumo.total.nascidos}
          </p>
          {sexos(resumo.total) && (
            <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80">
              {resumo.total.machos} machos · {resumo.total.femeas} fêmeas
            </p>
          )}
        </div>
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-3 dark:border-rose-900 dark:bg-rose-950/40">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
            <Skull className="h-4 w-4" />
            Mortes em {ano}
          </p>
          <p className="mt-1 text-2xl font-black tabular-nums text-rose-800 dark:text-rose-300">
            {resumo.total.mortes}
          </p>
        </div>
      </div>

      <p className="px-1 text-xs text-slate-500 dark:text-slate-400">{nomeEscolha}</p>

      {/* Mês a mês, com as raças embaixo de cada mês */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <div className="grid grid-cols-[minmax(0,1fr)_5rem_5rem] gap-x-2 rounded-t-[11px] bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
          <span>Mês</span>
          <span className="text-right">Nascidos</span>
          <span className="text-right">Mortes</span>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {resumo.meses.map((m, i) => {
            const futuro =
              ano > hoje.getFullYear() || (ano === hoje.getFullYear() && i > hoje.getMonth());
            const nada = m.total.nascidos === 0 && m.total.mortes === 0;
            return (
              <div key={i} className={cn("px-3 py-2", futuro && nada && "opacity-40")}>
                <div className="grid grid-cols-[minmax(0,1fr)_5rem_5rem] gap-x-2 text-sm">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">{MESES[i]}</span>
                  <Numero valor={m.total.nascidos} cor="verde" forte />
                  <Numero valor={m.total.mortes} cor="vermelho" forte />
                </div>
                {m.racas.length > 0 && (
                  <div className="mt-1 space-y-0.5">
                    {m.racas.map(([raca, c]) => (
                      <div
                        key={raca}
                        className="grid grid-cols-[minmax(0,1fr)_5rem_5rem] gap-x-2 text-xs text-slate-500 dark:text-slate-400"
                      >
                        <span className="min-w-0 break-words pl-3">
                          {raca}
                          {sexos(c) && (
                            <span className="ml-1 text-[10px] text-slate-400">({sexos(c)})</span>
                          )}
                          <NumerosMortos tags={c.mortos} />
                        </span>
                        <Numero valor={c.nascidos} cor="verde" />
                        <Numero valor={c.mortes} cor="vermelho" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* O ano inteiro por raça */}
      <section className="rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
        <div className="px-3 pt-2.5 pb-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
          Por raça — {ano}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_5rem_5rem] gap-x-2 bg-slate-50 px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800 dark:text-slate-400">
          <span>Raça</span>
          <span className="text-right">Nascidos</span>
          <span className="text-right">Mortes</span>
        </div>
        {resumo.racas.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-slate-400 dark:text-slate-500">
            Nenhum nascimento nem morte em {ano}.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {resumo.racas.map(([raca, c]) => (
              <div
                key={raca}
                className="grid grid-cols-[minmax(0,1fr)_5rem_5rem] gap-x-2 px-3 py-2 text-sm"
              >
                <span className="min-w-0 break-words text-slate-800 dark:text-slate-100">
                  {raca}
                  {sexos(c) && (
                    <span className="block text-[10px] text-slate-400">{sexos(c)}</span>
                  )}
                  <NumerosMortos tags={c.mortos} />
                </span>
                <Numero valor={c.nascidos} cor="verde" forte />
                <Numero valor={c.mortes} cor="vermelho" forte />
              </div>
            ))}
            <div className="grid grid-cols-[minmax(0,1fr)_5rem_5rem] gap-x-2 rounded-b-[11px] bg-slate-50 px-3 py-2 text-sm font-bold dark:bg-slate-800">
              <span className="text-slate-800 dark:text-slate-100">Total</span>
              <Numero valor={resumo.total.nascidos} cor="verde" forte />
              <Numero valor={resumo.total.mortes} cor="vermelho" forte />
            </div>
          </div>
        )}
      </section>

      <p className="flex items-start gap-1.5 text-[11px] text-slate-400 dark:text-slate-500">
        <Info className="mt-px h-3.5 w-3.5 flex-shrink-0" />
        <span>
          Nascido = cada parto lançado no sistema, no mês da data de nascimento; a raça é a da cria
          quando ela tem cadastro, senão a da mãe. Morte = animal que saiu do rebanho com o motivo
          “morte”, no mês da saída. M = machos, F = fêmeas. Mortes de tanque e galpão (peixe e ave)
          ficam na aba Tanques. Segue o tipo e a raça escolhidos no menu.
        </span>
      </p>
    </div>
  );
}

/** "Morreu: nº 123" / "Morreram: nº 123, 456" — embaixo da raça. */
function NumerosMortos({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <span className="block text-[11px] font-semibold text-rose-600 dark:text-rose-400">
      {tags.length === 1 ? "Morreu" : "Morreram"}: nº {tags.join(", ")}
    </span>
  );
}

function Numero({
  valor,
  cor,
  forte,
}: {
  valor: number;
  cor: "verde" | "vermelho";
  forte?: boolean;
}) {
  if (valor === 0)
    return <span className="text-right tabular-nums text-slate-300 dark:text-slate-600">—</span>;
  return (
    <span
      className={cn(
        "text-right tabular-nums",
        forte && "font-bold",
        cor === "verde"
          ? "text-emerald-700 dark:text-emerald-400"
          : "text-rose-600 dark:text-rose-400"
      )}
    >
      {valor}
    </span>
  );
}
