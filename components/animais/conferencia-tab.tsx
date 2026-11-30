"use client";

import { useMemo, useState, useTransition } from "react";
import { ArrowRight, Check, Search, Users } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn, formatDate, localDateISO } from "@/lib/utils";
import { addAnimaisAoGrupo } from "@/app/(app)/animais/actions";
import { SPECIES_META, categoryLabel, criacaoPorLote, speciesOf } from "./animal-shared";
import type { AnimalGrupo, AnimalGrupoAnimal, AnimalSpecies, AnimalWithInfo } from "@/lib/types";

interface Props {
  grupos: AnimalGrupo[];
  membros: AnimalGrupoAnimal[];
  /** Todo mundo que já entrou no rebanho — aqui só vale quem está nele hoje. */
  animals: AnimalWithInfo[];
  /** O tipo escolhido no menu "Tipo e raça" — null = todos. */
  speciesFixa: AnimalSpecies | null;
}

const ordemTag = (a: { tag: string }, b: { tag: string }) =>
  a.tag.localeCompare(b.tag, "pt-BR", { numeric: true });

/** Para a busca: sem espaço e sem diferença de maiúscula. */
const chave = (s: string) => s.toUpperCase().replace(/\s+/g, "");

/**
 * CONFERÊNCIA: todos os animais do rebanho de hoje, separados por tipo, com o
 * lote em que cada um está. Serve para conferir no curral. Tocando no animal
 * aparece "Deseja mover para qual lote?" com os lotes já cadastrados daquele
 * tipo — escolher um põe o animal lá a partir de hoje, pelo mesmo caminho da
 * aba Lotes (a entrada no lote antigo fecha e o histórico fica guardado).
 */
export function ConferenciaTab({ grupos, membros, animals, speciesFixa }: Props) {
  const [busca, setBusca] = useState("");
  const [escolhidoId, setEscolhidoId] = useState<string | null>(null);

  /** Onde cada animal está hoje: animal → entrada aberta. */
  const entradaAtual = useMemo(() => {
    const m = new Map<string, AnimalGrupoAnimal>();
    for (const x of membros) if (!x.left_on) m.set(x.animal_id, x);
    return m;
  }, [membros]);
  const grupoById = useMemo(() => new Map(grupos.map((g) => [g.id, g])), [grupos]);

  /** O rebanho de hoje, um bloco por tipo (peixe e ave não têm brinco). */
  const blocos = useMemo(() => {
    const q = chave(busca.trim());
    const porTipo = new Map<AnimalSpecies, AnimalWithInfo[]>();
    for (const a of animals) {
      if (a.active === false || criacaoPorLote(a.species)) continue;
      const sp = speciesOf(a.species);
      if (speciesFixa && sp !== speciesFixa) continue;
      if (q && !chave(a.tag).includes(q) && !chave(a.tag_antigo ?? "").includes(q)) continue;
      const lista = porTipo.get(sp) ?? [];
      lista.push(a);
      porTipo.set(sp, lista);
    }
    return (Object.keys(SPECIES_META) as AnimalSpecies[])
      .filter((sp) => porTipo.has(sp))
      .map((sp) => ({ species: sp, lista: (porTipo.get(sp) ?? []).sort(ordemTag) }));
  }, [animals, speciesFixa, busca]);

  const escolhido = escolhidoId ? animals.find((a) => a.id === escolhidoId) ?? null : null;

  if (speciesFixa && criacaoPorLote(speciesFixa)) {
    return (
      <p className="text-xs text-slate-400 dark:text-slate-500 py-8 text-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700">
        {SPECIES_META[speciesFixa].plural} se separam por tanque/galpão — veja a aba Tanques.
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <p className="text-[12px] text-slate-500 dark:text-slate-400">
          Todos os animais do rebanho, com o lote em que cada um está. Toque no animal para
          mudar de lote.
        </p>
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
          <Input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Procurar o nº do animal"
            inputMode="search"
            className="h-11 pl-9 uppercase"
          />
        </div>
      </div>

      {blocos.length === 0 ? (
        <p className="text-xs text-slate-400 dark:text-slate-500 py-8 text-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700">
          {busca.trim() ? "Nenhum animal com esse número." : "Nenhum animal no rebanho."}
        </p>
      ) : (
        blocos.map(({ species, lista }) => {
          const semLote = lista.filter((a) => !entradaAtual.has(a.id)).length;
          return (
            <section key={species} className="space-y-2">
              <div className="flex items-baseline gap-2">
                <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  {SPECIES_META[species].plural}
                </h3>
                <span className="text-sm font-bold tabular-nums text-produmar-700 dark:text-produmar-300">
                  {lista.length}
                </span>
                {semLote > 0 && (
                  <span className="ml-auto text-[11px] text-amber-700 dark:text-amber-400">
                    {semLote} sem lote
                  </span>
                )}
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-6 gap-1.5">
                {lista.map((a) => {
                  const ent = entradaAtual.get(a.id);
                  const lote = ent ? grupoById.get(ent.grupo_id) : null;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setEscolhidoId(a.id)}
                      className="min-h-[56px] rounded-lg border border-slate-200 bg-white px-1.5 py-1.5 text-center transition-colors active:scale-[0.97] dark:border-slate-700 dark:bg-slate-900"
                    >
                      <span className="block text-sm font-bold tabular-nums leading-tight text-slate-900 dark:text-slate-100 truncate">
                        {a.tag}
                      </span>
                      <span
                        className={cn(
                          "mt-0.5 block text-[10px] leading-tight truncate",
                          lote
                            ? "text-produmar-700 dark:text-produmar-300"
                            : "text-amber-600 dark:text-amber-400"
                        )}
                      >
                        {lote ? lote.name : "sem lote"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })
      )}

      <MoverDeLoteDialog
        animal={escolhido}
        onClose={() => setEscolhidoId(null)}
        grupos={grupos}
        entrada={escolhido ? entradaAtual.get(escolhido.id) ?? null : null}
        membros={membros}
      />
    </div>
  );
}

// ── "Deseja mover para qual lote?" ──────────────────────────────────────────

function MoverDeLoteDialog({
  animal,
  onClose,
  grupos,
  entrada,
  membros,
}: {
  animal: AnimalWithInfo | null;
  onClose: () => void;
  grupos: AnimalGrupo[];
  entrada: AnimalGrupoAnimal | null;
  membros: AnimalGrupoAnimal[];
}) {
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  /** O lote tocado — fica marcado enquanto grava. */
  const [indo, setIndo] = useState<string | null>(null);

  const species = speciesOf(animal?.species);
  const atual = entrada ? grupos.find((g) => g.id === entrada.grupo_id) ?? null : null;

  /** Quantos estão em cada lote hoje — ajuda a reconhecer o lote. */
  const contagem = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of membros) if (!x.left_on) m.set(x.grupo_id, (m.get(x.grupo_id) ?? 0) + 1);
    return m;
  }, [membros]);

  const opcoes = grupos
    .filter((g) => g.active && g.species === species)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { numeric: true }));

  function fechar() {
    if (isPending) return;
    setError(null);
    setIndo(null);
    onClose();
  }

  function mover(g: AnimalGrupo) {
    if (!animal || isPending) return;
    setError(null);
    setIndo(g.id);
    startTransition(async () => {
      const r = await addAnimaisAoGrupo({
        grupo_id: g.id,
        animal_ids: [animal.id],
        joined_on: localDateISO(),
      });
      setIndo(null);
      if (r && "error" in r && r.error) return setError(r.error);
      onClose();
    });
  }

  return (
    <Dialog open={!!animal} onOpenChange={(v) => !v && fechar()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="dark:text-slate-100 pr-6">Deseja mover para qual lote?</DialogTitle>
        </DialogHeader>

        {animal && (
          <div className="space-y-4">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2.5">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {animal.tag}
                </span>
                <span className="text-[12px] text-slate-500 dark:text-slate-400 truncate">
                  {categoryLabel(animal.category, animal.sex, animal.species)}
                  {animal.breed_name ? ` · ${animal.breed_name}` : ""}
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">
                Lote atual:{" "}
                {atual ? (
                  <>
                    <strong>{atual.name}</strong>
                    {entrada && (
                      <span className="text-slate-500 dark:text-slate-400">
                        {" "}
                        · desde {formatDate(entrada.joined_on)}
                      </span>
                    )}
                  </>
                ) : (
                  <strong className="text-amber-700 dark:text-amber-400">sem lote</strong>
                )}
              </p>
            </div>

            {opcoes.length === 0 ? (
              <p className="text-xs text-slate-400 dark:text-slate-500 py-6 text-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700">
                Nenhum lote de {SPECIES_META[species].plural.toLowerCase()} cadastrado. Crie o lote
                na aba Lotes.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-[50vh] overflow-y-auto">
                {opcoes.map((g) => {
                  const eAtual = atual?.id === g.id;
                  const n = contagem.get(g.id) ?? 0;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      disabled={eAtual || isPending}
                      onClick={() => mover(g)}
                      className={cn(
                        "flex w-full min-h-[52px] items-center gap-3 rounded-xl border px-3 py-2 text-left transition-colors active:scale-[0.99]",
                        eAtual
                          ? "border-produmar-300 bg-produmar-50 dark:border-produmar-800 dark:bg-produmar-950/30"
                          : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900",
                        isPending && !eAtual && indo !== g.id && "opacity-50"
                      )}
                    >
                      <Users className="w-4 h-4 flex-shrink-0 text-produmar-600 dark:text-produmar-400" />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {g.name}
                        </span>
                        <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                          {n} {n === 1 ? "animal" : "animais"}
                          {g.notes ? ` · ${g.notes}` : ""}
                        </span>
                      </span>
                      {eAtual ? (
                        <span className="flex items-center gap-1 text-[11px] font-semibold text-produmar-700 dark:text-produmar-300 flex-shrink-0">
                          <Check className="w-4 h-4" />
                          lote atual
                        </span>
                      ) : indo === g.id ? (
                        <span className="text-[11px] font-semibold text-produmar-700 dark:text-produmar-300 flex-shrink-0">
                          Movendo...
                        </span>
                      ) : (
                        <ArrowRight className="w-4 h-4 flex-shrink-0 text-slate-400" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {atual && opcoes.length > 0 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                O animal sai de {atual.name} hoje e entra no lote escolhido a partir de hoje. O
                histórico fica guardado.
              </p>
            )}

            {error && (
              <p className="text-sm text-red-600 bg-red-50 px-3 py-2 rounded-lg border border-red-100 dark:bg-red-950/30 dark:border-red-900/40 dark:text-red-400">
                {error}
              </p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
